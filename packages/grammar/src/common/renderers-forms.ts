// Common form and input renderers. Every control shares the Field contract (label, description,
// error, required/disabled/read-only/invalid) and stamps the same `data-grammar-*` state hooks.
import { Field } from "../core/leaf/Field/index.js"
import { Textarea } from "../core/branch/Textarea/index.js"
import { SearchField } from "../core/leaf/SearchField/index.js"
import { NumberField } from "../core/leaf/NumberField/index.js"
import { Checkbox } from "../core/leaf/Checkbox/index.js"
import { Switch } from "../core/leaf/Switch/index.js"
import { Slider } from "../core/leaf/Slider/index.js"
import { DateField } from "../core/leaf/DateField/index.js"
import { TimeField } from "../core/leaf/TimeField/index.js"
import { FileButton } from "../core/composite/FileButton/index.js"
import { FileDropzone } from "../core/branch/FileDropzone/index.js"
import { Fieldset } from "../core/frame/Fieldset/index.js"
import { Form } from "../core/frame/Form/index.js"
import { CheckboxGroup } from "../core/composite/CheckboxGroup/index.js"
import { RadioGroup } from "../core/composite/RadioGroup/index.js"
import { Select } from "../core/branch/Select/index.js"
import { CopyField } from "../core/branch/CopyField/index.js"
import { ComboBox } from "../core/branch/ComboBox/index.js"
import { DatePicker } from "../core/branch/DatePicker/index.js"
import { DateRangePicker } from "../core/branch/DateRangePicker/index.js"
import { ColorPicker } from "../core/branch/ColorPicker/index.js"

export { Field, type FieldControlAttributes, type FieldControlProps, type FieldProps } from "../core/leaf/Field/index.js"
export { Textarea, type SecretTextareaProps, type TextareaMentionOption, type TextareaMentions, type TextareaProps, type TextareaSend, type TextareaStartAction } from "../core/branch/Textarea/index.js"
export { SearchField, type SearchFieldProps } from "../core/leaf/SearchField/index.js"
export { NumberField, type NumberFieldProps } from "../core/leaf/NumberField/index.js"
export { Checkbox, type CheckboxProps } from "../core/leaf/Checkbox/index.js"
export { Switch, type SwitchKind, type SwitchProps, type SwitchSize } from "../core/leaf/Switch/index.js"
export { Slider, type SliderProps, type SliderValue } from "../core/leaf/Slider/index.js"
export { DateField, type DateFieldProps, type DateGranularity } from "../core/leaf/DateField/index.js"
export { TimeField, type TimeFieldProps } from "../core/leaf/TimeField/index.js"
export { FileButton, type FileButtonProps } from "../core/composite/FileButton/index.js"
export { FileDropzone, type FileDropzoneProps } from "../core/branch/FileDropzone/index.js"
export { Fieldset, type FieldsetProps } from "../core/frame/Fieldset/index.js"
export { Form, type FormProps, type FormValidationErrors } from "../core/frame/Form/index.js"
export type { FormGridColumns } from "../core/frame/FormGrid/index.js"
export { CheckboxGroup, type CheckboxGroupProps, type ChoiceOption, type ChoiceOrientation } from "../core/composite/CheckboxGroup/index.js"
export { RadioGroup, type RadioGroupAppearance, type RadioGroupProps, type RadioOption, type RadioResult, type RadioResultLabels } from "../core/composite/RadioGroup/index.js"
export { radioGroupAppearanceOf, radioVerdictOf } from "../core/composite/RadioGroup/rules.js"
export { Select, type ListOption, type SelectOption, type SelectProps } from "../core/branch/Select/index.js"
export { CopyField, type CopyFieldMaskedProps, type CopyFieldPlainProps, type CopyFieldProps, type CopyFieldState } from "../core/branch/CopyField/index.js"
export { ComboBox, type ComboBoxProps } from "../core/branch/ComboBox/index.js"
export { DatePicker, type DatePickerProps } from "../core/branch/DatePicker/index.js"
export { DateRangePicker, type DateRangePickerProps, type DateRangeValue } from "../core/branch/DateRangePicker/index.js"
export { ColorPicker, type ColorPickerPreset, type ColorPickerProps } from "../core/branch/ColorPicker/index.js"

/** The form group of Common renderers, spread into `COMMON_GRAMMAR_COMPONENTS`. */
export const COMMON_FORMS_COMPONENTS = Object.freeze({
    Checkbox, CheckboxGroup, ColorPicker, ComboBox, CopyField, DateField, DatePicker, DateRangePicker, Field,
    Fieldset, FileButton, FileDropzone, Form, NumberField, RadioGroup, SearchField, Select,
    Slider, Switch, Textarea, TimeField,
} as const)
