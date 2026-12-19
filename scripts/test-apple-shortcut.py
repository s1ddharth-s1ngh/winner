"""Exercise the generated workflow with synthetic samples. Does not replace an iPhone test."""
from copy import deepcopy
from datetime import datetime, timezone
import importlib.util
import json
from pathlib import Path
import re
import unittest

spec = importlib.util.spec_from_file_location('builder', Path(__file__).with_name('build-apple-shortcut.py'))
builder = importlib.util.module_from_spec(spec)
spec.loader.exec_module(builder)

NATIVE_SCHEMA = json.loads(Path(__file__).with_name('fixtures').joinpath('shortcut-native-parameters.json').read_text())['actions']


def validate_native_parameters(workflow):
    """Check exported wire shapes against native metadata, not our simulator."""
    for action in workflow['WFWorkflowActions']:
        name, params = action['WFWorkflowActionIdentifier'], action['WFWorkflowActionParameters']
        schema = NATIVE_SCHEMA.get(name)
        if schema:
            for key, value in params.items():
                if key in ('UUID', 'GroupingIdentifier', 'WFControlFlowMode') or (name.endswith('.documentpicker.open') and key == 'WFShowFilePicker'):
                    continue
                assert key in schema['parameters'], f'{name}: unknown parameter {key}'
                kind = schema['parameters'][key]
                if kind in ('WFTextInputParameter', 'WFDateFieldParameter', 'WFRegexFieldParameter'):
                    assert isinstance(value, str) or isinstance(value, dict) and value.get('WFSerializationType') == 'WFTextTokenString', f'{name}.{key}: text/date field needs a token string'
                if key in schema.get('enumerations', {}) and isinstance(value, str):
                    assert value in schema['enumerations'][key], f'{name}.{key}: invalid wire value {value}'
            if name.endswith('.text.match'):
                assert params.get('text'), 'Match Text requires the native text parameter'
        if name.endswith('.conditional') and params['WFControlFlowMode'] == 0 and params['WFCondition'] not in (100, 101):
            numeric = 'WFNumberValue' in params
            subject = params['WFInput']['Variable']['Value']
            expected = 'WFNumberContentItem' if numeric else 'WFStringContentItem'
            assert any(a.get('CoercionItemClass') == expected for a in subject.get('Aggrandizements', [])), 'If comparison needs an explicitly typed subject'
            if not numeric:
                value = params['WFConditionalActionString']
                assert isinstance(value, str) or value.get('WFSerializationType') == 'WFTextTokenString', 'If text comparison needs a token string'


def timestamp(value):
    return datetime.fromisoformat(value.replace('Z', '+00:00')).timestamp()


class Stopped(Exception):
    pass


class Runtime:
    def __init__(self, samples=None, config=None, key=None, context=None):
        self.samples = samples or {}
        self.config = config
        self.context = context
        self.health_reads = 0
        self.opened_urls = []
        self.variables, self.outputs, self.uploads, self.alerts, self.tokens = {}, {}, [], [], []
        workflow = builder.build()
        self.actions = workflow['WFWorkflowActions']
        if key is not None:  # what iOS does with the answer to the import question
            question = workflow['WFWorkflowImportQuestions'][0]
            self.actions[question['ActionIndex']]['WFWorkflowActionParameters'][question['ParameterKey']] = key
        self.matches = {}
        stack = []
        for i, action in enumerate(self.actions):
            p = action['WFWorkflowActionParameters']
            if 'WFControlFlowMode' not in p:
                continue
            if p['WFControlFlowMode'] == 0:
                stack.append([i, None])
            elif p['WFControlFlowMode'] == 1:
                stack[-1][1] = i
            else:
                begin, alternate = stack.pop()
                self.matches[begin] = (alternate, i)
        assert not stack

    def value(self, value):
        if not isinstance(value, dict):
            return value
        kind, body = value.get('WFSerializationType'), value.get('Value')
        if kind == 'WFTextTokenAttachment':
            if body['Type'] == 'ActionOutput':
                result = self.outputs[body['OutputUUID']]
            elif body['Type'] == 'ExtensionInput':
                result = self.config
            else:
                result = self.variables.get(body['VariableName'], '')
            for conversion in body.get('Aggrandizements', []):
                if conversion.get('CoercionItemClass') == 'WFNumberContentItem':
                    result = float(result or 0)
                elif conversion.get('CoercionItemClass') == 'WFStringContentItem':
                    result = '' if result is None else str(result)
            return result
        if kind == 'WFTextTokenString':
            text = body['string']
            for position, ref in sorted(body.get('attachmentsByRange', {}).items(), key=lambda item: int(item[0][1:].split(',')[0]), reverse=True):
                offset = int(position[1:].split(',')[0])
                item = self.value(builder.ref(ref))
                if isinstance(item, (dict, list)):
                    item = json.dumps(item)
                text = text[:offset] + str('' if item is None else item) + text[offset + 1:]
            return text
        if kind == 'WFDictionaryFieldValue':
            return {self.value(item['WFKey']): self.value(item['WFValue']) for item in body['WFDictionaryFieldValueItems']}
        return value

    def execute(self, begin=0, end=None, depth=0):
        i = begin
        while i < (len(self.actions) if end is None else end):
            action = self.actions[i]
            name = action['WFWorkflowActionIdentifier'].removeprefix('is.workflow.actions.')
            p = action['WFWorkflowActionParameters']
            v = lambda key: self.value(p.get(key))
            result = None
            if name in ('conditional', 'repeat.each'):
                alternate, close = self.matches[i]
                if name == 'repeat.each':
                    key = 'Repeat Item' + (f' {depth + 1}' if depth else '')
                    for item in v('WFInput') or []:
                        self.variables[key] = item
                        self.execute(i + 1, close, depth + 1)
                else:
                    left, code = self.value(p['WFInput']['Variable']), p['WFCondition']
                    numeric = 'WFNumberValue' in p
                    right = v('WFNumberValue' if numeric else 'WFConditionalActionString')
                    if numeric:
                        left, right = float(left or 0), float(right or 0)
                    conditions = {100: lambda: left is not None and left != '' and left != [], 101: lambda: left is None or left == '' or left == [], 4: lambda: left == right, 5: lambda: left != right, 0: lambda: left < right, 1: lambda: left <= right, 2: lambda: left > right, 3: lambda: left >= right}
                    if conditions[code]():
                        self.execute(i + 1, alternate or close, depth)
                    elif alternate:
                        self.execute(alternate + 1, close, depth)
                i = close + 1
                continue
            if name == 'gettext': result = v('WFTextActionText')
            elif name == 'number': result = v('WFNumberActionNumber')
            elif name == 'count':
                items = v('Input')
                result = (1 if items else 0) if isinstance(items, str) else len(items or [])  # a File is one item
            elif name == 'setvariable': self.variables[p['WFVariableName']] = v('WFInput')
            elif name == 'dictionary': result = v('WFItems')
            elif name == 'detect.dictionary': result = json.loads(v('WFInput')) if isinstance(v('WFInput'), str) else v('WFInput')
            elif name == 'getvalueforkey':
                if v('WFDictionaryKey') in (None, ''): raise RuntimeError('No key was provided to the Get Dictionary Value action.')
                result = (v('WFInput') or {}).get(v('WFDictionaryKey'), '')
            elif name == 'setvalueforkey':
                if v('WFDictionaryKey') in (None, ''): raise RuntimeError('No key was provided to the Set Dictionary Value action.')
                result = deepcopy(v('WFDictionary'))
                result[v('WFDictionaryKey')] = v('WFDictionaryValue')
            elif name == 'math':
                a, b = float(v('WFInput')), float(v('WFMathOperand'))
                operation = p.get('WFMathOperation', '+')
                result = {'+': lambda: a + b, '-': lambda: a - b, '\u00f7': lambda: a / b, '\u00d7': lambda: a * b}[operation]()
            elif name == 'round': result = round(float(v('WFInput')))
            elif name == 'text.match': result = re.findall(p['WFMatchTextPattern'], str(v('text')))
            elif name == 'date': result = v('WFDateActionDate')
            elif name == 'gettimebetweendates': result = timestamp(v('WFInput')) - timestamp(v('WFTimeUntilFromDate'))
            elif name == 'format.date':
                result = v('WFDate')
                if p.get('WFDateFormatStyle') == 'Custom':  # the simulated phone is on UTC
                    assert p['WFDateFormat'] == 'HH'
                    result = datetime.fromisoformat(result.replace('Z', '+00:00')).strftime('%H')
            elif name == 'filter.health.quantity':
                self.health_reads += 1
                filters = p['WFContentItemFilter']['Value']['WFActionParameterFilterTemplates']
                kind = filters[0]['Values']['Enumeration']['Value']
                date_filter = filters[1]
                assert date_filter['Operator'] == 1001 and date_filter['Values']['Unit'] == 16
                cutoff = timestamp('2026-12-07T20:00:00Z') - float(date_filter['Values']['Number']) * 86400
                result = sorted((row for row in self.samples.get(kind, []) if timestamp(row['Start Date']) >= cutoff), key=lambda row: row['Start Date'])
            elif name == 'properties.health.quantity': result = v('WFInput')[p['WFContentItemPropertyName']]
            elif name == 'downloadurl':
                assert v('WFURL') == builder.ENDPOINT
                assert v('WFHTTPHeaders')['Authorization'].startswith('Bearer wfl_')
                self.tokens.append(v('WFHTTPHeaders')['Authorization'].removeprefix('Bearer '))
                if p['WFHTTPMethod'] == 'GET':
                    result = {'ok': True, 'since': '2026-12-05T08:00:00Z', 'days': [{'date': day, 'start': timestamp(day + 'T00:00:00Z'), 'end': timestamp(end)} for day, end in [('2026-12-06', '2026-12-07T00:00:00Z'), ('2026-12-07', '2026-12-07T20:00:00Z')]]}
                    if self.context is not None: result = self.context
                else:
                    self.uploads.append(v('WFJSONValues'))
                    result = {'ok': True}
            elif name == 'alert': self.alerts.append(v('WFAlertActionMessage'))
            elif name == 'exit': raise Stopped()
            elif name == 'output': self.result = v('WFOutput'); raise Stopped()
            elif name == 'openurl': self.opened_urls.append(v('WFInput'))
            elif name not in ('comment', 'openurl'): raise AssertionError(name)
            self.outputs[p['UUID']] = result
            i += 1

    def run(self):
        try: self.execute()
        except Stopped: pass
        return self


KEY = 'wfl_' + 'a' * 64
CONFIG = json.dumps({'version': 1, 'endpoint': builder.ENDPOINT, 'token': KEY, 'timezone': 'UTC'})
def sample(start, end, value, source='Watch'):
    return {'Start Date': start, 'End Date': end, 'Value': value, 'Source': source}


TODAY_STEPS = [sample('2026-12-07T08:00:00Z', '2026-12-07T09:00:00Z', 800)]


class ShortcutTests(unittest.TestCase):
    def test_native_parameter_contract(self):
        validate_native_parameters(builder.build())

    def test_native_contract_rejects_the_previous_missing_match_input(self):
        workflow = builder.build()
        action = next(a for a in workflow['WFWorkflowActions'] if a['WFWorkflowActionIdentifier'].endswith('.text.match'))
        params = action['WFWorkflowActionParameters']
        params['WFText'] = params.pop('text')
        with self.assertRaisesRegex(AssertionError, 'unknown parameter WFText'):
            validate_native_parameters(workflow)

    def test_native_contract_rejects_untyped_dictionary_comparison(self):
        workflow = builder.build()
        action = next(a for a in workflow['WFWorkflowActions'] if a['WFWorkflowActionParameters'].get('WFCondition') == 5)
        del action['WFWorkflowActionParameters']['WFInput']['Variable']['Value']['Aggrandizements']
        with self.assertRaisesRegex(AssertionError, 'explicitly typed'):
            validate_native_parameters(workflow)

    def test_invalid_token_is_refused_before_any_request(self):
        run = Runtime(config=CONFIG.replace('wfl_', 'invalid_')).run()
        self.assertEqual((run.uploads, run.tokens), ([], []))
        self.assertIn('prepare your connection', run.alerts[-1])

    def test_invalid_version_is_refused(self):
        config = json.loads(CONFIG)
        config['version'] = 9
        run = Runtime(config=json.dumps(config)).run()
        self.assertEqual(run.uploads, [])
        self.assertIn('update this connection', run.alerts[-1])

    def test_no_input_and_no_key_explains_setup_without_any_request(self):
        for key in (None, '', 'not a key', ' ' + KEY):
            run = Runtime({'Steps': TODAY_STEPS}, key=key).run()
            self.assertEqual((run.uploads, run.tokens, run.health_reads), ([], [], 0))
            self.assertEqual(run.opened_urls, [])  # an https link would open Safari from the Home Screen app
            self.assertIn('[KEY]', run.alerts[-1])

    def test_stored_key_syncs_without_input(self):
        run = Runtime({'Steps': TODAY_STEPS}, key=KEY).run()
        self.assertEqual(run.alerts, [])
        self.assertEqual(run.tokens, [KEY, KEY])
        self.assertEqual(float(run.uploads[0]['steps']), 800)
        self.assertEqual(run.result, 'done')

    def test_sync_now_input_wins_over_the_stored_key(self):
        other = 'wfl_' + 'b' * 64
        run = Runtime({'Steps': TODAY_STEPS}, config=CONFIG, key=other).run()
        self.assertEqual(run.tokens, [KEY, KEY])
        self.assertTrue(run.uploads)

    def test_automation_without_data_stays_silent(self):
        for samples in ({}, {'Steps': [sample('2026-12-06T10:00:00Z', '2026-12-06T11:00:00Z', 120)]}):
            run = Runtime(samples, key=KEY).run()
            self.assertEqual((run.uploads, run.alerts), ([], []))
            self.assertIn('[HEALTH-', Runtime(samples, config=CONFIG).run().alerts[-1])  # Sync now still explains

    def test_no_file_storage_and_one_empty_key_question(self):
        workflow = builder.build()
        identifiers = [a['WFWorkflowActionIdentifier'] for a in workflow['WFWorkflowActions']]
        self.assertFalse(any('documentpicker' in name for name in identifiers))
        [question] = workflow['WFWorkflowImportQuestions']
        action = workflow['WFWorkflowActions'][question['ActionIndex']]
        self.assertEqual(action['WFWorkflowActionIdentifier'], 'is.workflow.actions.gettext')
        self.assertEqual((question['Category'], question['ParameterKey'], question['DefaultValue']), ('Parameter', 'WFTextActionText', ''))
        self.assertEqual(action['WFWorkflowActionParameters']['WFTextActionText'], '')

    def test_first_if_has_one_complete_input_condition(self):
        action = next(a for a in builder.build()['WFWorkflowActions'] if a['WFWorkflowActionIdentifier'] == 'is.workflow.actions.conditional')
        params = action['WFWorkflowActionParameters']
        self.assertEqual(params['WFCondition'], 100)
        self.assertEqual(params['WFInput']['Variable']['Value'], {'Type': 'ExtensionInput'})
        self.assertNotIn('WFConditions', params)

    def test_empty_health_never_sends_fake_zeros_or_receipts(self):
        run = Runtime(config=CONFIG).run()
        self.assertEqual(run.uploads, [])
        self.assertIn('[HEALTH-EMPTY]', run.alerts[-1])

    def test_missing_server_days_is_not_reported_as_empty_health(self):
        for days in (None, [], [{'date': '2026-12-07'}]):
            run = Runtime(config=CONFIG, context={'ok': True, 'days': days}).run()
            self.assertEqual(run.uploads, [])
            self.assertEqual(run.health_reads, 0)
            self.assertIn('[SYNC-DATES]', run.alerts[-1])

    def test_broad_query_does_not_upload_old_or_future_samples(self):
        rows = [sample('2026-12-05T21:00:00Z', '2026-12-05T22:00:00Z', 800), sample('2026-12-07T21:00:00Z', '2026-12-07T21:05:00Z', 100)]
        run = Runtime({'Steps': rows}, config=CONFIG).run()
        self.assertEqual(run.uploads, [])
        self.assertIn('steps 2', run.alerts[-1])
        self.assertIn('[HEALTH-EXCLUDED]', run.alerts[-1])

    def test_old_history_outside_query_is_not_read(self):
        rows = [sample('2026-11-01T08:00:00Z', '2026-11-01T09:00:00Z', 800)]
        run = Runtime({'Steps': rows}, config=CONFIG).run()
        self.assertEqual(run.uploads, [])
        self.assertIn('[HEALTH-EMPTY]', run.alerts[-1])

    def test_timezone_boundaries_preserve_overnight_sleep_and_midnight_steps(self):
        context = {'ok': True, 'days': [
            {'date': '2026-12-06', 'start': timestamp('2026-12-05T18:30:00Z'), 'end': timestamp('2026-12-06T18:30:00Z')},
            {'date': '2026-12-07', 'start': timestamp('2026-12-06T18:30:00Z'), 'end': timestamp('2026-12-07T18:30:00Z')},
        ]}
        run = Runtime({'Steps': [sample('2026-12-06T18:29:00Z', '2026-12-06T18:30:00Z', 7), sample('2026-12-06T18:30:00Z', '2026-12-06T18:35:00Z', 42)],
                       'Sleep': [sample('2026-12-06T17:30:00Z', '2026-12-07T01:30:00Z', 'Asleep')]}, config=CONFIG, context=context).run()
        self.assertEqual(len(run.uploads), 1)
        self.assertEqual(run.uploads[0]['date'], '2026-12-07')
        self.assertEqual(run.uploads[0]['sleep_minutes'], '480')
        self.assertEqual(float(run.uploads[0]['steps']), 42)

    def test_only_today_is_sent(self):
        # Release 10: one pass over the samples for today; yesterday is never re-sent.
        yesterday = [sample('2026-12-06T10:00:00Z', '2026-12-06T11:00:00Z', 120)]
        run = Runtime({'Steps': yesterday, 'Sleep': [sample('2026-12-05T23:00:00Z', '2026-12-06T07:00:00Z', 'Asleep')]}, config=CONFIG).run()
        self.assertEqual(run.uploads, [])
        self.assertIn('[HEALTH-EXCLUDED]', run.alerts[-1])

    def test_unrecognized_sleep_is_distinguished_from_no_samples(self):
        run = Runtime({'Sleep': [sample('2026-12-06T23:00:00Z', '2026-12-07T07:00:00Z', 'Unknown')]}, config=CONFIG).run()
        self.assertEqual(run.uploads, [])
        self.assertIn('sleep 1', run.alerts[-1])
        self.assertIn('[HEALTH-EXCLUDED]', run.alerts[-1])

    def test_same_day_totals_choose_one_source_and_preserve_missing_fields(self):
        rows = [sample('2026-12-07T08:00:00Z', '2026-12-07T09:00:00Z', 500), sample('2026-12-07T10:00:00Z', '2026-12-07T11:00:00Z', 400), sample('2026-12-07T08:00:00Z', '2026-12-07T09:00:00Z', 800, 'iPhone'), sample('2026-12-06T10:00:00Z', '2026-12-06T11:00:00Z', 120)]
        run = Runtime({'Steps': rows}, config=CONFIG).run()
        self.assertEqual([float(row['steps']) for row in run.uploads], [800 + 400])  # 08h: iPhone 800 beats Watch 500; 120 is yesterday's
        self.assertTrue(all(row['flights'] == '' and row['sleep_minutes'] == '' for row in run.uploads))
        self.assertEqual(run.result, 'done')
        self.assertEqual(Runtime({'Steps': rows}, key=KEY).run().uploads, run.uploads)

    def test_iphone_fills_the_hours_the_watch_missed(self):
        # Watch charging 08-09: Health counts the iPhone there, the Watch elsewhere. Same hour: the larger source only.
        rows = [sample('2026-12-07T08:05:00Z', '2026-12-07T08:30:00Z', 600, 'iPhone'),
                sample('2026-12-07T10:00:00Z', '2026-12-07T10:20:00Z', 900, 'Watch'), sample('2026-12-07T10:05:00Z', '2026-12-07T10:25:00Z', 850, 'iPhone'),
                sample('2026-12-07T10:40:00Z', '2026-12-07T10:50:00Z', 100, 'Watch')]
        run = Runtime({'Steps': rows}, config=CONFIG).run()
        self.assertEqual(float(run.uploads[0]['steps']), 600 + 1000)

    def test_personal_file_has_the_key_and_no_question(self):
        workflow = builder.build(KEY)
        self.assertEqual(workflow['WFWorkflowImportQuestions'], [])
        self.assertIn(KEY, json.dumps(workflow))
        plist = builder.plistlib.dumps(builder.build(builder.KEY_PLACEHOLDER), sort_keys=False).decode()
        self.assertEqual(plist.replace(builder.KEY_PLACEHOLDER, KEY), builder.plistlib.dumps(workflow, sort_keys=False).decode())
        template = Path(__file__).parents[1].joinpath('supabase', 'functions', 'apple-shortcut', 'template.ts').read_text(encoding='utf-8')
        self.assertIn(f'export const TEMPLATE = {json.dumps(plist)}', template)  # regenerated with the builder

    def test_sleep_unions_stages_and_picks_main_session_instead_of_nap(self):
        rows = [sample('2026-12-06T23:00:00Z', '2026-12-07T07:30:00Z', 'In Bed'), sample('2026-12-06T23:00:00Z', '2026-12-07T07:00:00Z', 'Asleep'), sample('2026-12-06T23:00:00Z', '2026-12-07T03:00:00Z', 'Core'), sample('2026-12-07T03:00:00Z', '2026-12-07T07:00:00Z', 'REM'), sample('2026-12-07T07:00:00Z', '2026-12-07T07:30:00Z', 'Awake'), sample('2026-12-07T14:00:00Z', '2026-12-07T14:30:00Z', 'Asleep')]
        run = Runtime({'Sleep': rows}, config=CONFIG).run()
        self.assertEqual(len(run.uploads), 1)
        self.assertEqual(run.uploads[0]['sleep_minutes'], '480')
        self.assertEqual(run.uploads[0]['sleep_start'], '2026-12-06T23:00:00Z')
        self.assertEqual(run.uploads[0]['sleep_end'], '2026-12-07T07:00:00Z')

    def test_italian_stages_exclude_in_bed_and_awake(self):
        rows = [sample('2026-12-06T23:00:00Z', '2026-12-07T04:00:00Z', 'Sonno profondo'), sample('2026-12-07T04:00:00Z', '2026-12-07T05:00:00Z', 'Sveglio'), sample('2026-12-06T23:00:00Z', '2026-12-07T08:00:00Z', 'A letto')]
        self.assertEqual(Runtime({'Sleep': rows}, config=CONFIG).run().uploads[0]['sleep_minutes'], '300')

    def test_empty_source_does_not_abort_sleep_or_steps(self):
        # Regression: sleep samples returned an empty Source and "No key was provided" aborted the run.
        sleep = [sample('2026-12-06T23:00:00Z', '2026-12-07T07:00:00Z', 'Asleep', '')]
        steps = [sample('2026-12-07T08:00:00Z', '2026-12-07T09:00:00Z', 500, ''), sample('2026-12-07T10:00:00Z', '2026-12-07T11:00:00Z', 400, 'iPhone')]
        run = Runtime({'Sleep': sleep, 'Steps': steps}, config=CONFIG).run()
        self.assertEqual(run.result, 'done')
        self.assertEqual(run.uploads[0]['sleep_minutes'], '480')
        self.assertEqual(float(run.uploads[0]['steps']), 500 + 400)  # different hours add up

    def test_sleep_of_two_sources_counts_each_minute_once(self):
        rows = [sample('2026-12-06T23:00:00Z', '2026-12-07T06:00:00Z', 'Core', 'Watch'), sample('2026-12-06T23:30:00Z', '2026-12-07T07:00:00Z', 'Asleep', 'iPhone')]
        run = Runtime({'Sleep': rows}, config=CONFIG).run()
        self.assertEqual(run.uploads[0]['sleep_minutes'], '480')

    def test_wrong_endpoint_never_receives_secrets(self):
        run = Runtime(config=CONFIG.replace(builder.ENDPOINT, 'https://example.test')).run()
        self.assertFalse(run.uploads)

    def test_artifact_contains_no_import_questions_or_health_write_actions(self):
        workflow = builder.build()
        identifiers = [a['WFWorkflowActionIdentifier'] for a in workflow['WFWorkflowActions']]
        self.assertFalse(any('.log' in name or 'ask' in name for name in identifiers))
        self.assertNotIn('wfl_' + 'a' * 64, json.dumps(workflow))
        self.assertEqual(workflow, builder.build())


if __name__ == '__main__': unittest.main()
