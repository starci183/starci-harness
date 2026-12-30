// proves: FE_COMPONENT_API
import test from 'node:test';
import { assertMoldCases } from '../../../../test/helpers/fe-mold-fixture.mjs';

test('the component mold answers every case of the colocated classNames and pure-half rules', (t) => assertMoldCases(t, 'fe-component-mold', (rule) => (rule === 'class-names-in-colocated-file' ? 'feClassNamesFile' : 'feBaseImportPair')));
