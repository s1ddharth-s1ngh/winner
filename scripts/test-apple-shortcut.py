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
    def __init__(self, samples=None, config=None, saved=None, shortcuts_folder_exists=False, context=None, blind=False):
        self.samples = samples or {}
        self.blind = blind  # the read returns nothing, as releases 5 and 6 did on an iPhone
        self.config = config
        # The default Shortcuts folder: absent until something is saved there; reading from a missing one throws.
        self.files = {} if saved is None else {builder.CONFIG_FILE: saved}
        self.shortcuts_folder_exists = shortcuts_folder_exists or saved is not None
        self.context = context
        self.health_reads = 0
        self.opened_urls = []
        self.variables, self.outputs, self.uploads, self.alerts = {}, {}, [], []
        self.actions = builder.build()['WFWorkflowActions']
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

    @property
    def saved(self):
        return self.files.get(builder.CONFIG_FILE)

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
            elif name in ('documentpicker.open', 'documentpicker.save'):
                # A hand-made folder object read nothing on the iPhone (releases 5 to 7): only the default folder is used.
                assert 'WFFile' not in p and 'WFFolder' not in p
                if name == 'documentpicker.open':
                    if not self.shortcuts_folder_exists: raise RuntimeError("The selected location doesn't exist")
                    result = None if self.blind else self.files.get(p['WFGetFilePath'])
                else:
                    self.shortcuts_folder_exists = True
                    self.files[p['WFFileDestinationPath']] = v('WFInput')
            elif name == 'date': result = v('WFDateActionDate')
            elif name == 'gettimebetweendates': result = timestamp(v('WFInput')) - timestamp(v('WFTimeUntilFromDate'))
            elif name == 'format.date': result = v('WFDate')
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


CONFIG = json.dumps({'version': 1, 'endpoint': builder.ENDPOINT, 'token': 'wfl_' + 'a' * 64, 'timezone': 'UTC'})
def sample(start, end, value, source='Watch'):
    return {'Start Date': start, 'End Date': end, 'Value': value, 'Source': source}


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

    def test_invalid_token_does_not_create_a_configuration_file(self):
        run = Runtime(config=CONFIG.replace('wfl_', 'invalid_')).run()
        self.assertIsNone(run.saved)
        self.assertEqual(run.uploads, [])
        self.assertIn('prepare your connection', run.alerts[-1])

    def test_invalid_version_does_not_create_a_configuration_file(self):
        config = json.loads(CONFIG)
        config['version'] = 9
        run = Runtime(config=json.dumps(config)).run()
        self.assertIsNone(run.saved)
        self.assertEqual(run.uploads, [])
        self.assertIn('update this connection', run.alerts[-1])

    def test_no_input_opens_setup_without_uploading(self):
        run = Runtime(shortcuts_folder_exists=False).run()  # no folder yet: the stub save creates it, the read finds nothing
        self.assertEqual(run.uploads, [])
        self.assertEqual(run.opened_urls, [])  # an https link would open Safari from the Home Screen app
        self.assertIn('not connected yet', run.alerts[-1])
        self.assertIn('[CONFIG 0]', run.alerts[-1])
        self.assertIsNone(run.saved)

    def test_setup_saves_locally_without_a_shortcuts_or_icloud_folder(self):
        run = Runtime(config=CONFIG, shortcuts_folder_exists=False).run()
        self.assertEqual(json.loads(run.saved), json.loads(CONFIG))
        resumed = Runtime(saved=run.saved, shortcuts_folder_exists=False).run()
        self.assertEqual(resumed.opened_urls, [])
        self.assertIn('[HEALTH-EMPTY]', resumed.alerts[-1])

    def test_file_actions_use_the_default_shortcuts_folder_and_the_same_path(self):
        actions = [(a['WFWorkflowActionIdentifier'], a['WFWorkflowActionParameters']) for a in builder.build()['WFWorkflowActions']]
        reads = [p for name, p in actions if name == 'is.workflow.actions.documentpicker.open']
        saves = [p for name, p in actions if name == 'is.workflow.actions.documentpicker.save']
        # No-input read + setup read-back; setup save + the stub that creates the folder before a read.
        self.assertEqual(len(reads), 2)
        self.assertEqual(len(saves), 2)
        for p in reads + saves:
            self.assertNotIn('WFFile', p)    # a hand-made "On My iPhone" folder object (releases 5-7) read nothing
            self.assertNotIn('WFFolder', p)
        for read in reads:
            self.assertEqual(read['WFGetFilePath'], builder.CONFIG_FILE)
            self.assertFalse(read['WFFileErrorIfNotFound'])
            self.assertFalse(read['WFShowFilePicker'])
        config_save = next(p for p in saves if p['WFFileDestinationPath'] == builder.CONFIG_FILE)
        self.assertFalse(config_save['WFAskWhereToSave'])
        self.assertTrue(config_save['WFSaveFileOverwrite'])

    def test_saved_configuration_is_read_back_by_a_later_run(self):
        saved = Runtime(config=CONFIG).run().saved
        run = Runtime(saved=saved).run()
        self.assertIn('[HEALTH-EMPTY]', run.alerts[-1])  # got past the configuration, up to Health

    def test_read_that_finds_nothing_reports_a_code_not_an_ios_error(self):
        run = Runtime(saved='{}', blind=True).run()
        self.assertEqual(run.uploads, [])
        self.assertIn('not connected yet', run.alerts[-1])
        self.assertIn('[CONFIG 0]', run.alerts[-1])

    def test_setup_run_still_syncs_and_then_reports_an_unreadable_file(self):
        rows = [sample('2026-12-07T08:00:00Z', '2026-12-07T09:00:00Z', 800)]
        ok = Runtime({'Steps': rows}, config=CONFIG).run()
        self.assertTrue(ok.uploads)
        self.assertNotIn('[CONFIG', ' '.join(ok.alerts))
        run = Runtime({'Steps': rows}, config=CONFIG, blind=True).run()
        self.assertTrue(run.uploads)  # the data was sent before the read-back
        self.assertIn('[CONFIG saved 0]', run.alerts[-1])

    def test_first_if_has_one_complete_input_condition(self):
        action = builder.build()['WFWorkflowActions'][1]
        self.assertEqual(action['WFWorkflowActionIdentifier'], 'is.workflow.actions.conditional')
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
        rows = [sample('2026-12-05T08:00:00Z', '2026-12-05T09:00:00Z', 800), sample('2026-12-07T21:00:00Z', '2026-12-07T21:05:00Z', 100)]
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
        run = Runtime({'Steps': [sample('2026-12-06T18:30:00Z', '2026-12-06T18:35:00Z', 42)],
                       'Sleep': [sample('2026-12-05T17:30:00Z', '2026-12-06T01:30:00Z', 'Asleep')]}, config=CONFIG, context=context).run()
        self.assertEqual(len(run.uploads), 2)
        self.assertEqual(run.uploads[0]['date'], '2026-12-06')
        self.assertEqual(run.uploads[0]['sleep_minutes'], '480')
        self.assertEqual(run.uploads[0]['steps'], '')
        self.assertEqual(float(run.uploads[1]['steps']), 42)
        self.assertEqual(run.uploads[1]['sleep_minutes'], '')

    def test_unrecognized_sleep_is_distinguished_from_no_samples(self):
        run = Runtime({'Sleep': [sample('2026-12-06T23:00:00Z', '2026-12-07T07:00:00Z', 'Unknown')]}, config=CONFIG).run()
        self.assertEqual(run.uploads, [])
        self.assertIn('sleep 1', run.alerts[-1])
        self.assertIn('[HEALTH-EXCLUDED]', run.alerts[-1])

    def test_same_day_totals_choose_one_source_and_preserve_missing_fields(self):
        rows = [sample('2026-12-07T08:00:00Z', '2026-12-07T09:00:00Z', 500), sample('2026-12-07T10:00:00Z', '2026-12-07T11:00:00Z', 400), sample('2026-12-07T08:00:00Z', '2026-12-07T09:00:00Z', 800, 'iPhone'), sample('2026-12-06T10:00:00Z', '2026-12-06T11:00:00Z', 120)]
        run = Runtime({'Steps': rows}, config=CONFIG).run()
        self.assertEqual([float(row['steps']) for row in run.uploads], [120, 900])
        self.assertTrue(all(row['flights'] == '' and row['sleep_minutes'] == '' for row in run.uploads))
        self.assertEqual(run.result, 'done')
        self.assertEqual(json.loads(run.saved), json.loads(CONFIG))
        self.assertEqual(Runtime({'Steps': rows}, saved=run.saved).run().uploads, run.uploads)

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
        self.assertEqual(float(run.uploads[0]['steps']), 500)

    def test_sleep_of_two_sources_counts_each_minute_once(self):
        rows = [sample('2026-12-06T23:00:00Z', '2026-12-07T06:00:00Z', 'Core', 'Watch'), sample('2026-12-06T23:30:00Z', '2026-12-07T07:00:00Z', 'Asleep', 'iPhone')]
        run = Runtime({'Sleep': rows}, config=CONFIG).run()
        self.assertEqual(run.uploads[0]['sleep_minutes'], '480')

    def test_wrong_endpoint_never_receives_secrets(self):
        run = Runtime(config=CONFIG.replace(builder.ENDPOINT, 'https://example.test')).run()
        self.assertFalse(run.uploads)
        self.assertIsNone(run.saved)

    def test_artifact_contains_no_import_questions_or_health_write_actions(self):
        workflow = builder.build()
        self.assertEqual(workflow['WFWorkflowImportQuestions'], [])
        identifiers = [a['WFWorkflowActionIdentifier'] for a in workflow['WFWorkflowActions']]
        self.assertFalse(any('.log' in name or 'ask' in name for name in identifiers))
        self.assertNotIn('wfl_' + 'a' * 64, json.dumps(workflow))
        self.assertEqual(workflow, builder.build())


if __name__ == '__main__': unittest.main()
