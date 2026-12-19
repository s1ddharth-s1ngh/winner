"""Build the credential-free Apple Shortcut. Sign the resulting plist before serving it.

Native action schemas: Apple Shortcuts exports documented in docs/guides/ios-shortcut.md.
Uses only built-in actions; no JavaScript execution or third-party iPhone app.
"""
from contextlib import contextmanager
from copy import deepcopy
from pathlib import Path
import json
import plistlib
import uuid

ROOT = Path(__file__).resolve().parents[1]
ENDPOINT = 'https://polaqebdiwycachxrdpb.supabase.co/functions/v1/ingest-health'
NAME = 'Winner for Life sync'
RELEASE = 12
# On the owner's iPhone Get File never read a saved configuration back (releases 5-8), so nothing is stored in
# files. Winner passes the configuration as input on every Sync now. Runs without input (automations, the
# shortcut's own icon) use the key pasted into the setup question when the shortcut is added.
KEY_PLACEHOLDER = 'WINNER_PERSONAL_KEY_PLACEHOLDER'
KEY_QUESTION = 'Paste your automatic sync key from Winner (Settings, Apple Health, Automatic sync). Leave empty to sync only from Winner.'

# Text/date fields serialize variable references as WFTextTokenString. Variable
# pickers and numeric fields use attachments instead (native WorkflowKit schema).
TEXT_PARAMETERS = {
    'conditional': {'WFConditionalActionString'},
    'text.match': {'text', 'WFMatchTextPattern'},
    'getvalueforkey': {'WFDictionaryKey'},
    'setvalueforkey': {'WFDictionaryKey', 'WFDictionaryValue'},
    'date': {'WFDateActionDate'},
    'gettimebetweendates': {'WFTimeUntilFromDate', 'WFInput'},
    'format.date': {'WFDate'},
}


def ref(value):
    return {'Value': value, 'WFSerializationType': 'WFTextTokenAttachment'}


def var(name):
    return ref({'Type': 'Variable', 'VariableName': name})


def typed(value, content_class):
    result = deepcopy(value)
    result['Value'].setdefault('Aggrandizements', []).append({
        'Type': 'WFCoercionVariableAggrandizement',
        'CoercionItemClass': content_class,
    })
    return result


def string(*parts):
    text, attachments = '', {}
    for part in parts:
        if isinstance(part, dict):
            attachments['{%d, 1}' % (len(text.encode('utf-16-le')) // 2)] = part['Value']
            text += '\ufffc'
        else:
            text += str(part)
    return {'Value': {'string': text, 'attachmentsByRange': attachments}, 'WFSerializationType': 'WFTextTokenString'}


def fields(values):
    return {'Value': {'WFDictionaryFieldValueItems': [
        {'WFItemType': 0, 'WFKey': string(key), 'WFValue': string(value)}
        for key, value in values.items()
    ]}, 'WFSerializationType': 'WFDictionaryFieldValue'}


class Workflow:
    def __init__(self):
        self.actions = []
        self.serial = 0
        self.depth = 0

    def uid(self):
        self.serial += 1
        return str(uuid.uuid5(uuid.NAMESPACE_URL, f'winner-health-v1/{self.serial}')).upper()

    def action(self, action, **params):
        for key in TEXT_PARAMETERS.get(action, ()):
            value = params.get(key)
            if isinstance(value, dict) and value.get('WFSerializationType') == 'WFTextTokenAttachment':
                params[key] = string(value)
        identity = self.uid()
        params['UUID'] = identity
        self.actions.append({'WFWorkflowActionIdentifier': f'is.workflow.actions.{action}', 'WFWorkflowActionParameters': params})
        return ref({'Type': 'ActionOutput', 'OutputUUID': identity, 'OutputName': 'Result'})

    def literal(self, value):
        if isinstance(value, (int, float)):
            return self.action('number', WFNumberActionNumber=value)
        return self.action('gettext', WFTextActionText=string(value))

    def set(self, name, value):
        if not isinstance(value, dict):
            value = self.literal(value)
        self.action('setvariable', WFVariableName=name, WFInput=value)
        return var(name)

    def get(self, value, key):
        return self.action('getvalueforkey', WFInput=value, WFDictionaryKey=key, WFGetDictionaryValueType='Value')

    def math(self, left, operation, right):
        params = {'WFInput': left, 'WFMathOperand': str(right) if isinstance(right, (int, float)) else right}
        if operation != '+':
            params['WFMathOperation'] = {'/': '\u00f7', '*': '\u00d7'}.get(operation, operation)
        return self.action('math', **params)

    def detail(self, sample, property):
        return self.action('properties.health.quantity', WFInput=sample, WFContentItemPropertyName=property)

    def epoch(self, date):
        return self.action('gettimebetweendates', WFTimeUntilFromDate=var('Epoch'), WFInput=typed(date, 'WFDateContentItem'), WFTimeUntilUnit='Seconds')

    def count(self, value):
        return self.action('count', Input=value, WFCountType='Items')

    def iso(self, date):
        return self.action('format.date', WFDate=date, WFDateFormatStyle='ISO 8601', WFISO8601IncludeTime=True)

    @contextmanager
    def condition(self, value, operator=100, compare=None, numeric=False):
        group = self.uid()
        # Dictionary values have no fixed type. Without an explicit coercion iOS
        # can discard the comparison and report an unfilled parameter on import.
        if compare is not None:
            value = typed(value, 'WFNumberContentItem' if numeric else 'WFStringContentItem')
        params = {'GroupingIdentifier': group, 'WFControlFlowMode': 0, 'WFInput': {'Type': 'Variable', 'Variable': value}, 'WFCondition': operator}
        if compare is not None:
            params['WFNumberValue' if numeric else 'WFConditionalActionString'] = compare
        self.action('conditional', **params)
        yield group
        self.action('conditional', GroupingIdentifier=group, WFControlFlowMode=2)

    def otherwise(self, group):
        self.action('conditional', GroupingIdentifier=group, WFControlFlowMode=1)

    @contextmanager
    def each(self, items):
        group = self.uid()
        self.depth += 1
        self.action('repeat.each', GroupingIdentifier=group, WFControlFlowMode=0, WFInput=items)
        yield var('Repeat Item' + (f' {self.depth}' if self.depth > 1 else ''))
        self.action('repeat.each', GroupingIdentifier=group, WFControlFlowMode=2)
        self.depth -= 1

    def fail(self, *message):
        self.action('alert', WFAlertActionTitle=f'Winner • sync v{RELEASE}', WFAlertActionMessage=string(*message), WFAlertActionCancelButtonShown=False)
        self.action('exit')

    def quiet_fail(self, *message):
        # Automations run often, also before Health has data for today: stay silent there, explain only to a person
        # who started the sync from Winner.
        with self.condition(ref({'Type': 'ExtensionInput'})) as group:
            self.fail(*message)
            self.otherwise(group)
            self.action('exit')

    def dictionary(self):
        return self.action('dictionary', WFItems=fields({}))

    def samples(self, kind):
        return self.action('filter.health.quantity', WFContentItemFilter={
            'Value': {'WFActionParameterFilterPrefix': 1, 'WFContentPredicateBoundedDate': False, 'WFActionParameterFilterTemplates': [
                {'Bounded': True, 'Operator': 4, 'Property': 'Type', 'Removable': False, 'Values': {'Enumeration': {'Value': kind, 'WFSerializationType': 'WFStringSubstitutableState'}}},
                # Health's native relative-date row uses calendar unit 16 (days).
                # Query a short window (fewer samples to loop over) without a server-date variable in this picker;
                # exact profile-timezone boundaries are applied below before sending.
                {'Bounded': True, 'Operator': 1001, 'Property': 'Start Date', 'Removable': False, 'Values': {'Number': '2', 'Unit': 16}},
            ]}, 'WFSerializationType': 'WFContentPredicateTableTemplate',
        }, WFContentItemSortProperty='Start Date', WFContentItemSortOrder='Oldest First', WFContentItemLimitEnabled=False)

    def source_sum(self, bucket, source, amount, totals='SourceTotals'):
        # Health can return an empty Source; an empty dictionary key aborts the whole run
        # ("No key was provided"). Group such samples under one fallback name instead.
        self.set('SourceName', source)
        with self.condition(var('SourceName'), 101):
            self.set('SourceName', 'Unknown')
        key = self.set('BucketKey', self.action('gettext', WFTextActionText=string(bucket, ' ', var('SourceName'))))
        self.set('PreviousTotal', self.get(var(totals), key))
        with self.condition(var('PreviousTotal'), 101):
            self.set('PreviousTotal', 0)
        self.set('SourceTotal', self.math(var('PreviousTotal'), '+', amount))
        self.set(totals, self.action('setvalueforkey', WFDictionary=var(totals), WFDictionaryKey=key, WFDictionaryValue=var('SourceTotal')))

    @contextmanager
    def within_day(self, seconds):
        with self.condition(seconds, 3, var('DayStart'), numeric=True):
            with self.condition(seconds, 0, var('DayEnd'), numeric=True):
                yield

    def asleep(self, sample):
        # Recognized English/Italian stage labels only. Unknown/awake/in-bed values
        # are omitted instead of being mistaken for sleep. Validate other locales on device.
        value = self.detail(sample, 'Value')
        return self.action('text.match', text=value, WFMatchTextPattern='(?i)^(?:asleep(?:\\s.*)?|core|deep|rem|sonno(?:\\s.*)?|addormentato(?:\\s.*)?|profondo|leggero|principale)$', WFMatchTextCaseSensitive=False)

    def keep_sleep(self):
        with self.condition(var('SessionSeconds'), 2, var('BestSeconds'), numeric=True):
            with self.within_day(var('SessionEndSeconds')):
                span = self.math(var('SessionEndSeconds'), '-', var('SessionStartSeconds'))
                with self.condition(span, 1, 57600, numeric=True):
                    self.set('BestSeconds', var('SessionSeconds'))
                    self.set('BestStart', var('SessionStart'))
                    self.set('BestEnd', var('SessionEnd'))


def build(key=''):
    """`key`: the published file leaves it empty and asks for it on import; the personal file has it filled in."""
    w = Workflow()
    w.action('comment', WFCommentActionText=f'Winner for Life — shortcut release {RELEASE}. Sync from Winner with Sync now, or paste your automatic sync key when adding this shortcut so automations can run it. Reads steps, stairs and sleep from Health and sends daily totals only to your Winner account. No Health data is written. The key stays inside this shortcut: do not share the shortcut after adding it. Source: github.com/s1ddharth-s1ngh/winner')
    # Filled by the import question; never set in the published file. Must stay a plain Text action.
    key_index = len(w.actions)
    w.set('StoredKey', w.action('gettext', WFTextActionText=key))
    with w.condition(ref({'Type': 'ExtensionInput'})) as group:
        w.set('Configuration', w.action('detect.dictionary', WFInput=ref({'Type': 'ExtensionInput'})))
        with w.condition(w.get(var('Configuration'), 'version'), 5, 1, numeric=True):
            w.fail('Open Winner and tap Connect Apple Health to update this connection.')
        with w.condition(w.get(var('Configuration'), 'endpoint'), 5, ENDPOINT):
            w.fail('This shortcut can only connect to Winner. Open Winner to set it up.')
        w.set('Token', w.get(var('Configuration'), 'token'))
        w.otherwise(group)
        w.set('Token', var('StoredKey'))
    valid = w.action('text.match', text=var('Token'), WFMatchTextPattern='^wfl_[0-9a-f]{64}$', WFMatchTextCaseSensitive=True)
    with w.condition(valid, 101):
        with w.condition(ref({'Type': 'ExtensionInput'})) as group:
            w.fail('Open Winner and tap Connect Apple Health to prepare your connection.')
            w.otherwise(group)
            # An https link would open Safari from the Home Screen app on every automation run.
            w.fail('Automatic sync is not set up. In Winner open Settings, Apple Health, Automatic sync, then add this shortcut again and paste the key. Or sync from Winner with Sync now. [KEY]')

    headers = fields({'Authorization': ''})
    headers['Value']['WFDictionaryFieldValueItems'][0]['WFValue'] = string('Bearer ', var('Token'))
    context = w.action('downloadurl', WFURL=ENDPOINT, WFHTTPMethod='GET', WFHTTPHeaders=headers)
    with w.condition(w.get(context, 'ok'), 5, 1, numeric=True):
        w.fail('Winner could not verify this connection. Return to Winner and connect again.')
    w.set('Days', w.get(context, 'days'))
    with w.condition(w.count(var('Days')), 5, 2, numeric=True):
        w.fail('Winner did not return the two sync dates. Return to Winner and try again. [SYNC-DATES]')
    w.set('Epoch', w.action('date', WFDateActionMode='Specified Date', WFDateActionDate='1970-01-01T00:00:00Z'))
    w.set('Sent', 0)
    # Fetch once per type; bound every date and sleep session using server-provided
    # profile-timezone boundaries, even when the phone is in another timezone.
    w.set('StepSamples', w.samples('Steps'))
    w.set('FlightSamples', w.samples('Flights Climbed'))
    w.set('SleepSamples', w.samples('Sleep'))
    for name in ('Step', 'Flight', 'Sleep'):
        w.set(name + 'Count', w.count(var(name + 'Samples')))
    total = w.math(w.math(var('StepCount'), '+', var('FlightCount')), '+', var('SleepCount'))
    with w.condition(total, 4, 0, numeric=True):
        w.quiet_fail('Health returned no steps, stairs or sleep samples from the last 2 days. Keep your iPhone unlocked and check Health access for this shortcut. [HEALTH-EMPTY]')

    # Only today is sent: one pass over the samples instead of one per day keeps the run short.
    # The server still returns [yesterday, today] (release 9 requires two dates), so keep the last one.
    with w.each(var('Days')) as day:
        w.set('Day', day)
    w.set('DayStart', w.get(var('Day'), 'start'))
    w.set('DayEnd', w.get(var('Day'), 'end'))
    with w.condition(var('DayStart'), 0, 1000000000, numeric=True):
        w.fail('Winner returned an invalid sync date. No activity was sent. [SYNC-DATES]')
    with w.condition(var('DayEnd'), 0, var('DayStart'), numeric=True):
        w.fail('Winner returned an invalid sync window. No activity was sent. [SYNC-DATES]')
    w.set('HasData', 0)
    # Health merges iPhone and Watch: when one was off (Watch charging), the other's steps count. Per clock hour
    # keep the source with the most, then add the hours, instead of the single largest source of the whole day.
    # shortcut: the repeated hour of a daylight-saving change counts once; Health's own merge is finer.
    for field, samples in [('Steps', 'StepSamples'), ('Flights', 'FlightSamples')]:
        w.set(field, '')
        w.set('SourceTotals', w.dictionary())
        w.set('HourBest', w.dictionary())
        w.set('Merged', 0)
        with w.each(var(samples)) as sample:
            w.set('SampleStart', w.detail(sample, 'Start Date'))
            start = w.epoch(var('SampleStart'))
            with w.within_day(start):
                w.set('Hour', w.action('format.date', WFDate=var('SampleStart'), WFDateFormatStyle='Custom', WFDateFormat='HH'))
                source = w.detail(sample, 'Source')
                amount = w.detail(sample, 'Value')
                w.source_sum(var('Hour'), source, amount)
                w.set('PreviousBest', w.get(var('HourBest'), var('Hour')))
                with w.condition(var('PreviousBest'), 101):
                    w.set('PreviousBest', 0)
                with w.condition(var('SourceTotal'), 3, var('PreviousBest'), numeric=True):
                    w.set('Merged', w.math(var('Merged'), '+', w.math(var('SourceTotal'), '-', var('PreviousBest'))))
                    w.set('HourBest', w.action('setvalueforkey', WFDictionary=var('HourBest'), WFDictionaryKey=var('Hour'), WFDictionaryValue=var('SourceTotal')))
                    w.set(field, var('Merged'))
                    w.set('HasData', 1)

    w.set('SleepStart', '')
    w.set('SleepEnd', '')
    w.set('SleepMinutes', '')
    w.set('BestSeconds', 0)
    w.set('SessionSeconds', 0)
    w.set('SessionEndSeconds', 0)
    # Sleep is not split by source: the asleep intervals of all sources are unioned
    # below, so an iPhone and a Watch covering one night count once. Sleep samples also
    # return an empty Source, which is why they must not be used as a dictionary key.
    with w.each(var('SleepSamples')) as sample:
        with w.condition(w.asleep(sample)):
            w.set('StartDate', w.detail(sample, 'Start Date'))
            w.set('EndDate', w.detail(sample, 'End Date'))
            w.set('StartSeconds', w.epoch(var('StartDate')))
            w.set('EndSeconds', w.epoch(var('EndDate')))
            gap = w.math(var('StartSeconds'), '-', var('SessionEndSeconds'))
            with w.condition(gap, 2, 10800, numeric=True):
                w.keep_sleep()
                w.set('SessionSeconds', 0)
                w.set('SessionStart', var('StartDate'))
                w.set('SessionStartSeconds', var('StartSeconds'))
                w.set('SessionEndSeconds', var('StartSeconds'))
            # Union the asleep intervals: duplicate totals/stages do not double-count.
            with w.condition(var('EndSeconds'), 2, var('SessionEndSeconds'), numeric=True):
                w.set('UnionStart', var('StartSeconds'))
                with w.condition(var('SessionEndSeconds'), 2, var('UnionStart'), numeric=True):
                    w.set('UnionStart', var('SessionEndSeconds'))
                additional = w.math(var('EndSeconds'), '-', var('UnionStart'))
                w.set('SessionSeconds', w.math(var('SessionSeconds'), '+', additional))
                w.set('SessionEnd', var('EndDate'))
                w.set('SessionEndSeconds', var('EndSeconds'))
    w.keep_sleep()
    with w.condition(var('BestSeconds'), 3, 60, numeric=True):
        w.set('SleepStart', w.iso(var('BestStart')))
        w.set('SleepEnd', w.iso(var('BestEnd')))
        minutes = w.math(var('BestSeconds'), '/', 60)
        w.set('SleepMinutes', w.action('round', WFInput=minutes, WFRoundTo='Ones Place', WFRoundMode='Normal'))
        w.set('HasData', 1)

    with w.condition(var('HasData'), 4, 1, numeric=True):
        response = w.action('downloadurl', WFURL=ENDPOINT, WFHTTPMethod='POST', WFHTTPHeaders=headers, WFHTTPBodyType='JSON', WFJSONValues=fields({
            'date': w.get(var('Day'), 'date'), 'steps': var('Steps'), 'flights': var('Flights'),
            'sleep_start': var('SleepStart'), 'sleep_end': var('SleepEnd'), 'sleep_minutes': var('SleepMinutes'),
        }))
        with w.condition(w.get(response, 'ok'), 5, 1, numeric=True):
            w.fail('Winner could not save your activity. Please return to Winner and try syncing again.')
        w.set('Sent', 1)
    with w.condition(var('Sent'), 4, 0, numeric=True):
        w.quiet_fail('Health samples were found, but none could be included for today in your Winner timezone. Samples: steps ', var('StepCount'), ', stairs ', var('FlightCount'), ', sleep ', var('SleepCount'), '. Check your profile timezone. Sleep needs recognized asleep stages. [HEALTH-EXCLUDED]')
    # A fixed output prevents x-success from leaking any health data or configuration.
    w.action('output', WFOutput=string('done'), WFNoOutputSurfaceBehavior='Do Nothing')
    return {
        'WFWorkflowName': NAME, 'WFWorkflowClientVersion': '3036.0.4', 'WFWorkflowClientRelease': '18.0',
        'WFWorkflowMinimumClientVersion': 900, 'WFWorkflowMinimumClientVersionString': '900',
        'WFWorkflowIcon': {'WFWorkflowIconStartColor': 4282601983, 'WFWorkflowIconGlyphNumber': 61440},
        'WFWorkflowTypes': [], 'WFWorkflowInputContentItemClasses': ['WFStringContentItem'],
        'WFWorkflowHasShortcutInputVariables': True,
        # A question would overwrite a filled-in key with its empty default.
        'WFWorkflowImportQuestions': [] if key else [{
            'ActionIndex': key_index,
            'Category': 'Parameter', 'ParameterKey': 'WFTextActionText', 'DefaultValue': '', 'Text': KEY_QUESTION,
        }],
        'WFWorkflowActions': w.actions,
    }


if __name__ == '__main__':
    target = ROOT / 'assets' / 'shortcuts' / f'{NAME}.unsigned.shortcut'
    target.parent.mkdir(parents=True, exist_ok=True)
    workflow = build()
    target.write_bytes(plistlib.dumps(workflow, sort_keys=False))
    # The apple-shortcut function puts a user's key in place of KEY_PLACEHOLDER, then signs the file.
    personal = plistlib.dumps(build(KEY_PLACEHOLDER), sort_keys=False).decode('utf-8')
    assert personal.count(KEY_PLACEHOLDER) == 1
    (ROOT / 'supabase' / 'functions' / 'apple-shortcut' / 'template.ts').write_bytes((
        '// Generated by scripts/build-apple-shortcut.py. Do not edit.\n'
        f'export const KEY_PLACEHOLDER = {json.dumps(KEY_PLACEHOLDER)}\n'
        f'export const RELEASE = {RELEASE}\n'
        f'export const TEMPLATE = {json.dumps(personal)}\n').encode('utf-8'))
    print(json.dumps({'file': str(target), 'actions': len(workflow['WFWorkflowActions'])}))
