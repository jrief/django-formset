import getDataValue from 'lodash.get';
import isEqual from 'lodash.isequal';
import isEmpty from 'lodash.isempty';
import isFinite from 'lodash.isfinite';
import isFunction from 'lodash.isfunction';
import isPlainObject from 'lodash.isplainobject';
import isString from 'lodash.isstring';
import setDataValue from 'lodash.set';
import template from 'lodash.template';
import Sortable, {SortableEvent} from 'sortablejs';
import {StyleHelpers, compareArrays, toAbsPath} from './helpers';
import {FileUploadWidget} from './FileUploadWidget';
import {FieldErrorPlaceholder} from './Widget';
import {parse} from '../build/tag-attributes';
import spinnerIcon from '../icons/spinner.svg';
import okayIcon from '../icons/okay.svg';
import bummerIcon from '../icons/bummer.svg';
import mainStyles from './DjangoFormset.scss';

const NON_FIELD_ERRORS = '__all__';
const COLLECTION_ERRORS = '_collection_errors_';
const MARKED_FOR_REMOVAL = '_marked_for_removal_';

const style = document.createElement('style');
style.innerText = mainStyles;
document.head.appendChild(style);

if (style.sheet instanceof CSSStyleSheet) {
	StyleHelpers.replaceMediaQueryStyles(
		-1,
		style.sheet,
		'django-formset',
		{
			'--django-formset-background-color': 'background-color',
			'--django-formset-foreground-color': 'color',
		},
		document.body
	);
}

function isTruthy(expression: any) : boolean {
	// since empty arrays evaluate to true, implement separately to examine for existance
	// when using the file upload widget. Check https://262.ecma-international.org/5.1/#sec-11.9.3
	// for details.
	if (Array.isArray(expression))
		return expression.length !== 0 && expression.every(v => isTruthy(v));
	if (isPlainObject(expression))
		return !isEmpty(expression);
	return Boolean(expression);
}

class BoundValue {
	public readonly value: FieldValue;

	constructor(value: FieldValue) {
		this.value = value;
	}
}


class FieldGroup {
	public readonly form: DjangoForm;
	public readonly name: string;
	public readonly element: HTMLElement;
	public readonly isInitialized: Promise<boolean>;
	private readonly pristineValue: BoundValue;
	private readonly fieldElements: Array<FieldElement>;
	private readonly initialDisabled: Array<boolean>;
	private readonly initialRequired: Array<boolean>;
	public readonly errorPlaceholder: FieldErrorPlaceholder;
	private readonly fileUploader?: FileUploadWidget;
	private readonly updateVisibility: Function;
	private readonly updateDisabled: Function;
	private readonly updateRequired: Function;

	constructor(form: DjangoForm, element: HTMLElement) {
		this.form = form;
		this.element = element;
		let resolveInitialized: Function;
		this.isInitialized = new Promise(r => resolveInitialized = r);
		const requiredAny = element.classList.contains('dj-required-any');

		// <div role="group"> can contain one or more <input type="checkbox"> or <input type="radio"> elements
		const allowedInputs = (i: Element) => i instanceof HTMLInputElement && i.name && i.form === form.element && i.type !== 'hidden';
		const inputElements = Array.from(element.getElementsByTagName('INPUT')).filter(allowedInputs) as Array<HTMLInputElement>;
		for (const element of inputElements) {
			switch (element.type) {
				case 'checkbox':
				case 'radio':
					element.addEventListener('input', () => {
						this.touch();
						this.inputted();
					});
					element.addEventListener('change', () => {
						requiredAny ? this.validateCheckboxSelectMultiple() : this.validate();
					});
					break;
				case 'file':
					// @ts-ignore
					this.fileUploader = new FileUploadWidget(this, element);
					element.addEventListener('invalid', () => this.errorPlaceholder.reportValidationError());
					break;
				default:
					element.addEventListener('focus', () => this.touch());
					element.addEventListener('input', () => this.inputted());
					element.addEventListener('blur', () => this.validate());
					element.addEventListener('invalid', () => this.errorPlaceholder.reportValidationError());
					break;
			}
		}
		this.fieldElements = [...inputElements];

		// <div role="group"> can contain at most one <select> element
		const allowedSelects = (s: Element) => s instanceof HTMLSelectElement && s.name && s.form === form.element;
		const selectElement = Array.from(element.getElementsByTagName('SELECT')).filter(allowedSelects).at(0);
		if (selectElement instanceof HTMLSelectElement) {
			selectElement.addEventListener('focusin', () => this.touch());
			selectElement.addEventListener('focusout', () => this.validate());
			selectElement.addEventListener('change', () => {
				this.clearCustomError();
				this.form.formset.aggregateValues();
				this.form.formset.updateOperability();
				this.setDirty()
			});
			selectElement.addEventListener('invalid', () => this.errorPlaceholder.reportValidationError());
			if (this.fieldElements.length === 0) {
				this.fieldElements = [selectElement];
			} else {
				this.fieldElements.push(selectElement);  // MultiWidget: append, do not overwrite
			}
		}

		// <div role="group"> can contain at most one <textarea> element
		const allowedTextAreas = (t: Element) => t instanceof HTMLTextAreaElement && t.name && t.form === form.element;
		const textAreaElement = Array.from(element.getElementsByTagName('TEXTAREA')).filter(allowedTextAreas).at(0);
		if (textAreaElement instanceof HTMLTextAreaElement) {
			textAreaElement.addEventListener('focus', () => {
				this.touch();
				this.clearCustomError();
			});
			textAreaElement.addEventListener('input', () => this.inputted());
			textAreaElement.addEventListener('blur', () => this.validate());
			textAreaElement.addEventListener('invalid', () => this.errorPlaceholder.reportValidationError());
			this.fieldElements = [textAreaElement];
		}
		if (textAreaElement && 'isInitialized' in textAreaElement) {
			// currently only the `<textarea is="django-richtext">` is initialized asynchronously
			if (textAreaElement.isInitialized) {
				resolveInitialized!(true);
			} else {
				// wait until the richtext editor is fully initialized
				textAreaElement.addEventListener('initialized', () => {
					resolveInitialized(textAreaElement.isInitialized)
				}, {once: true});
			}
		} else {
			resolveInitialized!(true);
		}

		this.errorPlaceholder = new FieldErrorPlaceholder(this.fieldElements[0]);
		this.name = this.assertUniqueName();
		this.initialDisabled = this.fieldElements.map(element => element.disabled);
		this.initialRequired = this.fieldElements.map(element => element.required);
		requiredAny ? this.validateCheckboxSelectMultiple() : this.validateBoundField();
		this.pristineValue = new BoundValue(this.aggregateValue());
		this.updateVisibility = this.evalVisibility('df-show', true) ?? this.evalVisibility('df-hide', false) ?? function() {};
		this.updateDisabled = this.evalDisable();
		this.updateRequired = this.evalRequire();
		this.untouch();
		this.setPristine();
	}

	public aggregateValue(): FieldValue {
		if (this.fieldElements.length === 1) {
			const element = this.fieldElements[0];
			if (element.type === 'checkbox') {
				return (element as HTMLInputElement).checked ? element.value : '';
			}
			if (element.type === 'select-multiple') {
				const select = element as HTMLSelectElement;
				return Array.from(select.selectedOptions).map(o => o.value);
			}
			if (element.type === 'file') {
				return this.fileUploader!.uploadedFiles;
			}
			if (element instanceof HTMLInputElement) {
				if (window.customElements.get('django-datefield') && element.getAttribute('is') === 'django-datefield'
				 || window.customElements.get('django-datecalendar') && element.getAttribute('is') === 'django-datecalendar'
				 || window.customElements.get('django-datepicker') && element.getAttribute('is') === 'django-datepicker') {
					const date = element.valueAsDate;
				 	return date ? new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10) : '';
				 }
				if (window.customElements.get('django-datetimefield') && element.getAttribute('is') === 'django-datetimefield'
				 || window.customElements.get('django-datetimecalendar') && element.getAttribute('is') === 'django-datetimecalendar'
				 || window.customElements.get('django-datetimepicker') && element.getAttribute('is') === 'django-datetimepicker') {
					const date = element.valueAsDate;
				 	return date ? new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().replace('T', ' ').slice(0, 16) : '';
				}
				if (window.customElements.get('django-daterangefield') && element.getAttribute('is') === 'django-daterangefield'
				 || window.customElements.get('django-daterangecalendar') && element.getAttribute('is') === 'django-daterangecalendar'
				 || window.customElements.get('django-daterangepicker') && element.getAttribute('is') === 'django-daterangepicker')
					return element.value ? element.value.split(';').map(v => v.slice(0, 10)) : ['', ''];
				if (window.customElements.get('django-datetimerangefield') && element.getAttribute('is') === 'django-datetimerangefield'
				 || window.customElements.get('django-datetimerangecalendar') && element.getAttribute('is') === 'django-datetimerangecalendar'
				 || window.customElements.get('django-datetimerangepicker') && element.getAttribute('is') === 'django-datetimerangepicker')
					return element.value ? element.value.split(';').map(v => v.slice(0, 16)) : ['', ''];
			}
			// all other input types just return their value
			return element.value;
		} else {
			const value = [];
			for (let element of this.fieldElements) {
				if (element.type === 'checkbox') {
					if ((element as HTMLInputElement).checked) {
						value.push(element.value);
					}
				} else if (element.type === 'radio') {
					if ((element as HTMLInputElement).checked)
						return element.value;
				} else {
					// For MultiWidget, we will have multiple elements
					value.push({name: element.name, value: element.value});
				}
			}
			return value;
		}
	}

	public setFieldValue(value: FieldValue) {
		if (this.fieldElements.length === 1) {
			const element = this.fieldElements[0];
			if (element.type === 'checkbox') {
				(element as HTMLInputElement).checked = value === element.value;
			} else if (element.type === 'select-multiple') {
				const newValues: Array<FieldValue> = Array.from((element as HTMLSelectElement).selectedOptions).map(o => o.value);
				newValues.push(value);
				element.value = newValues as any;
			} else if (element.type !== 'file') {
				element.value = value as string;
			}
		} else {
			const values = value as Array<string>;
			for (let element of this.fieldElements) {
				if (element.type === 'checkbox') {
					(element as HTMLInputElement).checked = values.includes(element.value);
				}
			}
		}
		this.validate();
	}

	public updateOperability(...args: any[]) {
		this.updateVisibility();
		this.updateDisabled();
		this.updateRequired();
		this.fieldElements.filter(
			fieldElement => isFunction((fieldElement as any).updateOperability)
		).forEach(
			fieldElement => (fieldElement as any).updateOperability(...args)
		);
	}

	public disableRequiredConstraint() {
		this.fieldElements.forEach(fieldElement => fieldElement.required = false);
	}

	public restoreRequiredConstraint() {
		this.fieldElements.forEach((fieldElement, index) => fieldElement.required = this.initialRequired[index]);
	}

	public get isValid(): boolean {
		return this.fieldElements[0].validity.valid;
	}

	private assertUniqueName() : string {
		let name = '__undefined__';
		const seen = new Set();
		const allowedDuplicateTypes = new Set(['checkbox', 'radio']);
		const duplicateTypeNames = new Map<string, string[]>();
		for (const element of this.fieldElements) {
			if (name === '__undefined__') {
				name = element.name;
			}

			if (allowedDuplicateTypes.has(element.type)) {
				if (!duplicateTypeNames.has(element.name)) {
					duplicateTypeNames.set(element.name, []);
				}
				duplicateTypeNames.get(element.name)!.push(element.type);
			} else {
				if (seen.has(element.name)) {
					throw new Error(`Duplicate name '${element.name}' on multiple input fields.`);
				}
				seen.add(element.name);
			}
		}

		// Checking that all 'checkbox' and 'radio' elements with the same name are consistent
		for (const [name, types] of duplicateTypeNames.entries()) {
			if (new Set(types).size !== 1) {
				throw new Error(`Inconsistent name '${name}' for elements of type 'checkbox' or 'radio'. All names must be the same.`);
			}
		}

		// MultiWidget: if several distinct names are detected, derive the base name (e.g., phone_number_0 → phone_number)
		if (seen.size > 1) {
			const match = name.match(/^(.+)_\d+$/);
			if (match) return match[1];
		}

		return name;
	}

	private evalVisibility(attribute: string, visible: boolean): Function|null {
		const attrValue = this.fieldElements[0]?.getAttribute(attribute);
		if (!isString(attrValue))
			return null;
		try {
			const evalExpression = new Function(`return ${parse(attrValue, {startRule: 'OperabilityExpression'})};`);
			return () => {
				const isHidden = visible != isTruthy(evalExpression.call(this));
				if (this.element.hasAttribute('hidden') !== isHidden) {
					this.fieldElements.forEach((elem, index) => elem.disabled = isHidden || this.initialDisabled[index]);
					this.element.toggleAttribute('hidden', isHidden);
				}
			};
		} catch (error) {
			throw new Error(`Error while parsing <... df-show/hide="${attrValue}">: ${error}.`);
		}
	}

	private evalDisable(): Function {
		const attrValue = this.fieldElements[0]?.getAttribute('df-disable');
		if (!isString(attrValue))
			return () => {};
		try {
			const evalExpression = new Function(`return ${parse(attrValue, {startRule: 'OperabilityExpression'})}`);
			return () => {
				const disable = isTruthy(evalExpression.call(this));
				this.fieldElements.forEach((elem, index) => elem.disabled = disable || this.initialDisabled[index]);
			}
		} catch (error) {
			throw new Error(`Error while parsing <... df-disable="${attrValue}">: ${error}.`);
		}
	}

	private evalRequire(): Function {
		const attrValue = this.fieldElements[0]?.getAttribute('df-require');
		if (!isString(attrValue))
			return () => {};
		try {
			const evalExpression = new Function(`return ${parse(attrValue, {startRule: 'OperabilityExpression'})}`);
			return () => {
				const require = isTruthy(evalExpression.call(this));
				this.fieldElements.forEach((elem) => elem.required = require);
				this.form.checkValidity();
			}
		} catch (error) {
			throw new Error(`Error while parsing <... df-require="${attrValue}">: ${error}.`);
		}
	}

	private getDataValue(path: Path) {
		return this.form.getDataValue(path, this.name);
	}

	public inputted() {
		if (isEqual(this.pristineValue, this.aggregateValue())) {
			this.setPristine();
		} else {
			this.setDirty();
		}
		this.clearCustomError();
		this.form.restoreRequiredConstraints();
	}

	private clearCustomError() {
		this.form.clearCustomErrors();
		this.errorPlaceholder.clearError();
	}

	public resetToInitial() {
		this.fileUploader?.resetToInitial();
		this.untouch();
		this.setPristine();
		this.errorPlaceholder.clearError();
	}

	public disableAllFields() {
		this.fieldElements.forEach(elem => elem.disabled = true);
	}

	public reenableAllFields() {
		this.fieldElements.forEach((elem, index) => elem.disabled = this.initialDisabled[index]);
	}

	public touch() {
		this.element.classList.remove('dj-untouched', 'dj-validated');
		this.element.classList.add('dj-touched');
	}

	public untouch() {
		this.element.classList.remove('dj-submitted', 'dj-touched');
		this.element.classList.add('dj-untouched');
	}

	private setDirty() {
		this.element.classList.remove('dj-submitted', 'dj-pristine');
		this.element.classList.add('dj-dirty');
	}

	public setPristine() {
		this.element.classList.remove('dj-dirty');
		this.element.classList.add('dj-pristine');
	}

	public get isPristine() {
		return this.element.classList.contains('dj-pristine');
	}

	public get isTouched() {
		return this.element.classList.contains('dj-touched');
	}

	public setSubmitted() {
		this.element.classList.add('dj-submitted');
	}

	public validate() {
		let element: FieldElement|null = null;
		for (element of this.fieldElements) {
			if (element instanceof HTMLInputElement && element.hasAttribute('is')) {
				// input fields converted to web components may additionally validate themselves
				element.checkValidity();
			}
			if (!element.validity.valid)
				break;
		}
		if (!element)
			throw new Error("No input element to validate.");

		if (!element.validity.valid) {
			if (element instanceof HTMLInputElement && element.type === 'file') {
				this.validateFileInput();
			}
		}
		if (this.form.validate() && !element.validity.valid) {
			// the form validated but the field did not, so dispatch an 'invalid' event
			element.dispatchEvent(new Event('invalid'));
		}
	}

	private validateCheckboxSelectMultiple(): boolean {
		// CheckboxSelectMultiple can be set to be required, which means that at least one checkbox
		// must be checked, just as a normal SelectMultiple field would behave.
		// If `<meta name="error-messages" custom_error="…" >` is set, we assume that at least one
		// checkbox of this field group is required.
		const message = this.errorPlaceholder.getMessage('customError');
		if (message && this.fieldElements.every(
			inputElement => {
				if (!(inputElement instanceof HTMLInputElement && inputElement.type === 'checkbox'))
					throw new Error("Expected input element of type 'checkbox'.");
				return !inputElement.checked;
			}
		)) {
			this.errorPlaceholder.reportCustomError(message);
			return false;
		}
		return true;
	}

	private validateFileInput(): boolean {
		if (this.fileUploader!.inProgress()) {
			// seems that file upload is still in progress => field shall not be valid
			this.errorPlaceholder.reportCustomError(gettext("File upload in progress."));
			return false;
		}
		return this.fileUploader!.inputElement.validity.valid;
	}

	private validateBoundField() {
		// By default, HTML input fields do not validate their bound value regarding their min-
		// and max-length. Therefore, this validation must be performed separately.
		if (this.fieldElements.length !== 1)
			return;
		const inputElement = this.fieldElements[0];
		if (!inputElement.value)
			return;
		if (inputElement.type === 'text' || inputElement instanceof HTMLTextAreaElement) {
			if (inputElement.minLength > 0 && inputElement.value.length < inputElement.minLength) {
				inputElement.setCustomValidity(gettext("Entered text is too short."));
			}
			if (inputElement.maxLength > 0 && inputElement.value.length > inputElement.maxLength) {
				inputElement.setCustomValidity(gettext("Entered text is too long."));
			}
		}
	}

	public setValidationError(): boolean {
		if (this.fieldElements[0] instanceof HTMLInputElement && this.fieldElements[0].type === 'file')
			return this.validateFileInput();

		for (let element of this.fieldElements) {
			if (!element.validity.valid) {
				return this.errorPlaceholder.reportValidationError();
			}
		}
		return true;
	}
}


class ButtonAction {
	constructor(func: Function, args: Array<any>) {
		this.func = func;
		this.args = args;
	}

	readonly func: Function;
	readonly args: Array<any>;
}


class ActionChain {
	constructor(successChain: Array<ButtonAction>, rejectChain: Array<ButtonAction>) {
		this.successChain = successChain;
		this.rejectChain = rejectChain;
	}

	readonly successChain: Array<ButtonAction>;
	readonly rejectChain: Array<ButtonAction>;
}


class TernaryAction {
	constructor(condition: Function, fulfilled: TernaryAction|ActionChain, otherwise: TernaryAction|ActionChain) {
		this.condition = condition;
		this.fulfilled = fulfilled;
		this.otherwise = otherwise;
	}

	readonly condition: Function;
	readonly fulfilled: TernaryAction|ActionChain;
	readonly otherwise: TernaryAction|ActionChain;
}


/*
 * Decorator for functions in class DjangoButton to make them eligible for chaining into an action queue.
 */
function allowedAction(target: any, propertyKey: string, descriptor: PropertyDescriptor) {
	const originalMethod = descriptor.value;
	descriptor.value = function(...args: any[]) {
		const result = originalMethod.apply(this, args);
		return isFunction(result) ? (...funcArgs: any[]) => result.apply(target, funcArgs) : result;
	};

	descriptor.value.isAllowedAction = true;  // tag function to be allowed as ButtonAction
	return descriptor;
}


class DjangoButton {
	private readonly formset: DjangoFormset;
	public readonly element: HTMLButtonElement;
	private readonly initialClass: string;
	private readonly isAutoDisabled: boolean;
	private readonly omitRestore: boolean;
	private clickHandler: Function = () => {};
	private readonly decoratorElement: HTMLElement|null;
	private readonly spinnerElement: HTMLElement;
	private readonly okayElement: HTMLElement;
	private readonly bummerElement: HTMLElement;
	public readonly path: Path = [];
	private readonly updateVisibility: Function;
	private readonly updateDisabled: Function;
	private readonly originalDecorator?: Node;
	private timeoutHandler?: number;

	constructor(formset: DjangoFormset, element: HTMLButtonElement, path: Path) {
		this.formset = formset;
		this.element = element;
		this.initialClass = element.getAttribute('class') ?? '';
		this.isAutoDisabled = element.hasAttribute('auto-disable');
		this.omitRestore = element.hasAttribute('omit-restore');
		this.decoratorElement = element.querySelector('.dj-button-decorator');
		this.originalDecorator = this.decoratorElement?.cloneNode(true);
		this.spinnerElement = document.createElement('i');
		this.spinnerElement.classList.add('dj-icon', 'dj-spinner');
		this.spinnerElement.innerHTML = spinnerIcon;
		this.okayElement = document.createElement('i');
		this.okayElement.classList.add('dj-icon', 'dj-okay');
		this.okayElement.innerHTML = okayIcon;
		this.bummerElement = document.createElement('i');
		this.bummerElement.classList.add('dj-icon', 'dj-bummer');
		this.bummerElement.innerHTML = bummerIcon;
		this.path = path;
		this.parseActionsQueue(element.getAttribute('df-click'));
		this.updateVisibility = this.evalVisibility('df-show', true) ?? this.evalVisibility('df-hide', false) ?? function() {};
		this.updateDisabled = this.evalDisable();
		element.addEventListener('click', this.clicked);
	}

	private evalVisibility(attribute: string, visible: boolean): Function|null {
		const attrValue = this.element.getAttribute(attribute);
		if (attrValue === null)
			return null;
		try {
			const evalExpression = new Function(`return ${parse(attrValue, {startRule: 'OperabilityExpression'})}`);
			return () => {
				const isHidden = visible != Boolean(evalExpression.call(this));
				if (this.element.hasAttribute('hidden') !== isHidden) {
					this.element.toggleAttribute('hidden', isHidden);
				}
			}
		} catch (error) {
			throw new Error(`Error while parsing <button df-show/hide="${attrValue}">: ${error}.`);
		}
	}

	private evalDisable(): Function {
		const attrValue = this.element.getAttribute('df-disable');
		if (!isString(attrValue))
			return () => {};
		try {
			const evalExpression = new Function(`return ${parse(attrValue, {startRule: 'OperabilityExpression'})}`);
			return () => this.element.disabled = evalExpression.call(this);
		} catch (error) {
			throw new Error(`Error while parsing <button df-disable="${attrValue}">: ${error}.`);
		}
	}

	/**
	 * Event handler to be called when someone clicks on the button.
	 */
	private clicked = (event: Event) => {
		if (event.currentTarget === this.element) {
			this.clickHandler();
		}
	};

	public autoDisable(formValidity: Boolean) {
		if (this.isAutoDisabled) {
			this.element.disabled = !formValidity;
		}
	}

	/**
	 * Disable the button for further submission.
	 */
	//@allowedAction
	private disable() {
		return (response: Response) => {
			this.element.disabled = true;
			return Promise.resolve(response);
		};
	}

	/**
	 * Re-enable the button for further submission.
	 */
	//@allowedAction
	private enable() {
		return (response: Response) => {
			this.element.disabled = false;
			return Promise.resolve(response);
		};
	}

	/**
	 * Validate form content and submit to the endpoint given in element `<django-formset>`.
	 */
	//@allowedAction
	submit(data?: Object) {
		return () => {
			return new Promise((resolve, reject) => {
				this.formset.submit(data).then(response =>
					response instanceof Response && response.status === 200 ? resolve(response) : reject(response)
				);
			});
		};
	}

	/**
	 * Validate the current form content and only submit that form's content to the endpoint given in element `<django-formset>`.
	 */
	//@allowedAction
	submitPartial(data?: Object) {
		return () => {
			return new Promise((resolve, reject) => {
				const path = this.path.slice(0, -1);
				this.formset.submitPartial(path, data).then(response =>
					response instanceof Response && response.status === 200 ? resolve(response) : reject(response)
				);
			});
		};
	}

	/**
	 * Reset form content to their initial values.
	 */
	//@allowedAction
	reset() {
		return (response: Response) => {
			this.formset.resetToInitial();
			return Promise.resolve(response);
		};
	}

	//@allowedAction
	private reload(includeQuery?: Boolean) {
		return (response: Response) => {
			includeQuery ? location.reload() : location.replace(window.location.pathname);
			// since the current page usually is reloaded before this promise resolves, add a delay
			// to prevent the restore handler from being called before the page is reloaded.
			return new Promise(resolve => window.setTimeout(() => resolve(response), 3000));
		};
	}

	/**
	 * Proceed to a given URL, if the response object returns status code 200.
	 * If the response object contains attribute `success_url`, proceed to that URL,
	 * otherwise proceed to the given fallback URL.
	 *
	 * @param proceedUrl (optional): If set, proceed to that URL regardless of the
	 * response status.
	 */
	//@allowedAction
	private proceed(proceedUrl?: string) {
		return async (response: Response) => {
			if (isString(proceedUrl) && proceedUrl.length > 0) {
				location.assign(proceedUrl);
			} else if (response instanceof Response && response.status === 200) {
				const body = await response.clone().json();
				if (body.success_url) {
					location.assign(body.success_url);
				} else {
					console.warn("Neither a success-, nor a proceed-URL are given.");
				}
			}
			// since the new URL is usually loaded before this promise resolves, add a delay
			// to prevent the restore handler from being called before the new page is loaded.
			return new Promise(resolve => window.setTimeout(() => resolve(response), 3000));
		}
	}

	/**
	 * Delay execution of the next task.
	 *
	 * @param ms: Time to wait in milliseconds.
	 */
	//@allowedAction
	private delay(ms: number) {
		return (response: Response) => new Promise(resolve => this.timeoutHandler = window.setTimeout(() => {
			this.timeoutHandler = undefined;
			resolve(response);
		}, ms));
	}

	/**
	 * Replace the button's decorator against a spinner icon.
	 */
	//@allowedAction
	private spinner() {
		return (response: Response) => {
			this.decoratorElement?.replaceChildren(this.spinnerElement);
			return Promise.resolve(response);
		};
	}

	/**
	 * Replace the button's decorator against an okay animation.
	 */
	//@allowedAction
	private okay(ms?: number) {
		return this.decorate(this.okayElement, ms);
	}

	/**
	 * Replace the button's decorator against a bummer animation.
	 */
	//@allowedAction
	private bummer(ms?: number) {
		return this.decorate(this.bummerElement, ms);
	}

	/**
	 * Add a CSS class to the button element.
	 *
	 * @param cssClass: The CSS class.
	 */
	//@allowedAction
	private addClass(cssClass: string) {
		return (response: Response) => {
			this.element.classList.add(cssClass);
			return Promise.resolve(response);
		};
	}

	/**
	 * Remove a CSS class from the button element.
	 *
	 * @param cssClass: The CSS class.
	 */
	//@allowedAction
	private removeClass(cssClass: string) {
		return (response: Response) => {
			this.element.classList.remove(cssClass);
			return Promise.resolve(response);
		};
	}

	/**
	 * Add a CSS class to the button element or remove it if it is already set.
	 *
	 * @param cssClass: The CSS class.
	 */
	//@allowedAction
	private toggleClass(cssClass: string) {
		return (response: Response) => {
			this.element.classList.toggle(cssClass);
			return Promise.resolve(response);
		};
	}

	/**
	 * Emit an event to the DOM.
	 *
	 * @param event: The named event.
	 */
	//@allowedAction
	private emit(namedEvent: string, detail?: Object) {
		return (response: Response) => {
			const options = {bubbles: true, cancelable: true};
			if (detail !== undefined) {
				Object.assign(options, {detail: detail});
				this.element.dispatchEvent(new CustomEvent(namedEvent, options));
			} else {
				this.element.dispatchEvent(new Event(namedEvent, options));
			}
			return Promise.resolve(response);
		};
	}

	/**
	 * For debugging purpose only: Intercept, log and forward the response object to the next handler.
	 * @param selector: If selector points onto a valid element in the DOM, the server response is inserted.
 	 */
	//@allowedAction
	private intercept(selector?: string) {
		return (response: Response) => {
			const body = {
				request: this.formset.buildBody(),
				response: null,
			};
			const element = selector ? document.querySelector(selector) : null;
			if (element) {
				response.clone().json().then(response => {
					body.response = response;
					element.innerHTML = JSON.stringify(body, null, '  ');
				});
			} else {
				console.info(body);
			}
			return Promise.resolve(response);
		}
	}

	/**
	 * Clear all errors in the current django-formset.
 	 */
	//@allowedAction
	private clearErrors() {
		return (response: Response) => {
			this.formset.clearErrors();
			return Promise.resolve(response);
		}
	}

	/**
	 * Scroll to first element reporting an error.
 	 */
	//@allowedAction
	private scrollToError() {
		return (response: Response) => {
			const errorReportElement = this.formset.findFirstErrorReport();
			if (errorReportElement) {
				errorReportElement.scrollIntoView({behavior: 'smooth'});
			}
			return Promise.resolve(response);
		}
	}

	/**
	 * Confirm a user response. If it is accepted proceed, otherwise reject.
 	 */
	//@allowedAction
	private confirm(message: string) {
		if (!isString(message))
			throw new Error("The confirm() action requires a message.");
		return (response: Response) => {
			if (window.confirm(message)) {
				return Promise.resolve(response);
			} else {
				return Promise.reject({});
			}
		}
	}

	/**
	 * Show an alert message with the response text for other types of errors, such as permission denied.
	 * This can be useful information to the end user in case the Django endpoint can not process a request.
 	 */
	//@allowedAction
	private alertOnError() {
		return (response: Response) => {
			if (response.status !== 422) {
				return new Promise(resolve => response.text().then(text => {
					window.alert(`${response.statusText}: ${text}`);
					resolve(response);
				}));
			}
			return Promise.resolve(response);
		}
	}

	/**
	 * Action to activate a button so that a dialog can be induced by it.
 	 */
	//@allowedAction
	private activate(...args: any[]) {
		return (response: Response) => {
			this.formset.updateOperability(this, ...args);
			return Promise.resolve(response);
		}
	}

	/**
	 * Transfer value from one element to another one.
 	 */
	//@allowedAction
	private setFieldValue(target: Path, source: FieldValue) {
		return (response: Response) => {
			this.formset.setFieldValue(target, source);
			return Promise.resolve(response);
		}
	}

	/**
	 * Transfer value from one element to another one.
 	 */
	//@allowedAction
	private setExtraData(target: Path, source: FieldValue) {
		return (response: Response) => {
			this.formset.setExtraData(target, source);
			return Promise.resolve(response);
		}
	}

	//@allowedAction
	private deletePartial(target: Path, source: FieldValue) {
		return (response: Response) => {
			if (isString(source) && parseInt(source)) {
				this.formset.deletePartial(target, source);
			}
			return Promise.resolve(response);
		}
	}

	/**
	 * Prefill partial form with data fetched from endpoint.
 	 */
	//@allowedAction
	private prefillPartial(pk: string) {
		return (path: Path) => {
			const response = this.formset.prefillPartial(pk, path);
			return Promise.resolve(response);
		}
	}

	/**
	 * Dummy action to be called in case of empty actionsQueue.
 	 */
	//@allowedAction
	private noop() {
		return (response: Response) => {
			return Promise.resolve(response);
		}
	}

	/*
	 * Called after all actions have been executed.
	 */
	private restore() {
		window.requestIdleCallback(() => this.restoreToInitial(), {timeout: 250});
	}

	private decorate(decorator: HTMLElement, ms?: number) {
		return (response: Response) => {
			this.decoratorElement?.replaceChildren(decorator);
			if (!isFinite(ms))
				return Promise.resolve(response);
			return new Promise(resolve => this.timeoutHandler = window.setTimeout(() => {
				this.timeoutHandler = undefined;
				resolve(response);
			}, ms));
		}
	}

	private setClickHandler(actions: TernaryAction|ActionChain) {
		const inner = (body?: JSONValue) => (action: any) : any => {
			return action instanceof ButtonAction ? action.func.call(this, ...action.args.map(inner(body)), body) : action;
		};

		const successHandler = (actions: Array<ButtonAction>) => {
			let promise: Promise<Response>|undefined;
			for (const action of actions.values()) {
				promise = promise ? promise.then(async response => {
					const body = response ? await response.clone().json() : {} as JSONValue;
					return action.func.apply(this, action.args.map(inner(body)))(response);
				}) : action.func.apply(this, action.args.map(inner()))();
			}
			return promise;
		};

		const rejectHandler = (actions: Array<ButtonAction>, response: Response) => {
			let promise: Promise<Response>|undefined;
			for (const action of actions.values()) {
				promise = promise ? promise.then(async response => {
					const body = response ? await response.clone().json() : {} as JSONValue;
					return action.func.apply(this, action.args.map(inner(body)))(response);
				}) : action.func.apply(this, action.args.map(inner()))(response);
			}
			return promise;
		};

		const actionHandler = (actions: ActionChain) => {
			successHandler(actions.successChain)?.then(() => {
				this.restore.apply(this);
			})?.catch((response: Response) => {
				rejectHandler(actions.rejectChain, response)?.finally(() => {
					this.restore.apply(this)
				});
			});
		};

		const ternaryHandler = (ternary: TernaryAction) => {
			if (ternary.condition.call(this)) {
				if (ternary.fulfilled instanceof ActionChain) {
					actionHandler(ternary.fulfilled);
				} else {
					ternaryHandler(ternary.fulfilled);
				}
			} else {
				if (ternary.otherwise instanceof ActionChain) {
					actionHandler(ternary.otherwise);
				} else {
					ternaryHandler(ternary.otherwise);
				}
			}
		};

		this.clickHandler = () => {
			if (actions instanceof ActionChain) {
				actionHandler(actions);
			} else {
				ternaryHandler(actions);
			}
		};
	}

	private parseActionsQueue(actionsQueue: string|null) {
		if (!actionsQueue)
			return;

		const innerAction = (action: any) => {
			if (isPlainObject(action) && isString(action._funcName) && Array.isArray(action._funcArgs)) {
				const func = this[action._funcName as keyof DjangoButton];
				if (!isFunction(func)/* || !func.hasOwnProperty('isAllowedAction')*/)
					throw new Error(`Unknown function '${action._funcName}'.`);
				return new ButtonAction(func, action._funcArgs.map(innerAction));
			}
			return action;
		};

		const createActions = (chain: Array<any>) => {
			const actions = chain.map(innerAction);
			if (actions.length === 0) {
				// each action queue must resolve at least once
				actions.push(new ButtonAction(this.noop, []));
			}
			return actions;
		};

		const createTernaries = (ternary: any) : TernaryAction|ActionChain => {
			if (ternary.condition === true)
				return new ActionChain(
					createActions(ternary.fulfilled.successChain),
					createActions(ternary.fulfilled.rejectChain)
				);

			return new TernaryAction(
				Function(ternary.condition),
				createTernaries(ternary.fulfilled),
				createTernaries(ternary.otherwise),
			);
		};

		try {
			const ast = parse(actionsQueue, {startRule: 'Ternary'});
			const actions = createTernaries(ast);
			this.setClickHandler(actions);
		} catch (error) {
			throw new Error(`Error while parsing <button df-click="${actionsQueue}">: ${error}.`);
		}
	}

	public restoreToInitial() {
		if (!this.omitRestore) {
			if (!this.isAutoDisabled) {
				this.element.disabled = false;
			}
			this.element.setAttribute('class', this.initialClass);
			if (this.originalDecorator) {
				this.decoratorElement?.replaceChildren(...this.originalDecorator.cloneNode(true).childNodes);
			}
		}
	}

	// to be called by code generated from the parser
	//@allowedAction
	private maxNumSiblingsReached() : boolean|null {
		return this.formset.maxNumSiblingsReached(this);
	}

	// to be called by code generated from the parser
	//@allowedAction
	private getDataValue(path: Path) {
		return this.formset.getDataValue(path);
	}

	// to be called by code generated from the parser
	//@allowedAction
	private getResponseValue(path: Path, body: JSONValue) {
		return getDataValue(body, path);
	}

	public updateOperability(...args: any[]) {
		this.updateVisibility();
		this.updateDisabled();
	}

	public abortAction() {
		if (this.timeoutHandler) {
			clearTimeout(this.timeoutHandler);
			this.timeoutHandler = undefined;
		}
	}
}


class DjangoFieldset {
	public readonly form: DjangoForm;
	private readonly element: HTMLFieldSetElement;
	private readonly updateVisibility: Function;
	private readonly updateDisabled: Function;

	constructor(form: DjangoForm, element: HTMLFieldSetElement) {
		this.form = form;
		this.element = element;
		this.updateVisibility = this.evalVisibility('df-show', true) ?? this.evalVisibility('df-hide', false) ?? function() {};
		this.updateDisabled = this.evalDisable();
	}

	private evalVisibility(attribute: string, visible: boolean): Function|null {
		const attrValue = this.element.getAttribute(attribute);
		if (attrValue === null)
			return null;
		try {
			const evalExpression = new Function(`return ${parse(attrValue, {startRule: 'OperabilityExpression'})}`);
			return () => {
				const isHidden = visible != Boolean(evalExpression.call(this));
				if (this.element.hasAttribute('hidden') !== isHidden) {
					this.element.toggleAttribute('hidden', isHidden);
				}
			}
		} catch (error) {
			throw new Error(`Error while parsing <fieldset df-show/hide="${attrValue}">: ${error}.`);
		}
	}

	private evalDisable(): Function {
		const attrValue = this.element.getAttribute('df-disable');
		if (!isString(attrValue))
			return () => {};
		try {
			const evalExpression = new Function(`return ${parse(attrValue, {startRule: 'OperabilityExpression'})}`);
			return () => this.element.disabled = evalExpression.call(this);
		} catch (error) {
			throw new Error(`Error while parsing <fieldset df-disable="${attrValue}">: ${error}.`);
		}
	}

	private handleCollapse() {
		const legendElement = this.element.querySelector(':scope > legend');
		if (legendElement instanceof HTMLLegendElement) {
			const fieldsetRect = this.element.getBoundingClientRect();
			const legendRect = legendElement.getBoundingClientRect();
			let collapsedHeight: number;
			if (Math.ceil(legendRect.top) >= Math.floor(fieldsetRect.top)) {
				collapsedHeight = legendRect.top - fieldsetRect.top + legendRect.height;
				collapsedHeight += parseFloat(getComputedStyle(legendElement).marginBottom);
			} else {
				collapsedHeight = 0;
			}
			this.element.style.setProperty('--collapsed-height', `${collapsedHeight}px`);
			legendElement.addEventListener('click', this.toggleCollapse);
		}
	}

	private toggleCollapse = (event: Event) => {
		this.element.ariaExpanded = this.element.ariaExpanded === 'true' ? 'false' : 'true';
	};

	private getDataValue(path: Path) : string|undefined {
		return this.form.getDataValue(path, `${this.element.name}.`);
	}

	public updateOperability(...args: any[]) {
		this.updateVisibility();
		this.updateDisabled();
	}
}


class DjangoForm {
	public readonly formset: DjangoFormset;
	public readonly element: HTMLFormElement;
	public readonly path: Path;
	public readonly fieldsets = Array<DjangoFieldset>(0);
	private readonly errorList: HTMLUListElement|null = null;
	private readonly errorPlaceholder: HTMLLIElement|null = null;
	public readonly fieldGroups = Array<FieldGroup>(0);
	public readonly hiddenInputFields = Array<HTMLInputElement>(0);
	public readonly isTransient: boolean;
	public markedForRemoval = false;

	constructor(formset: DjangoFormset, element: HTMLFormElement) {
		this.formset = formset;
		this.element = element;
		this.path = this.name?.split('.') ?? [];
		this.findFieldsets();
		const placeholder = element.nextElementSibling?.querySelector(':scope > .dj-form-errors > ul.dj-errorlist > li.dj-placeholder');
		if (placeholder) {
			this.errorList = placeholder.parentElement as HTMLUListElement;
			this.errorPlaceholder = this.errorList.removeChild(placeholder) as HTMLLIElement;
		}
		this.isTransient = this.element.hasAttribute('df-transient');
		this.element.addEventListener('submit', this.handleSubmit);
		this.element.addEventListener('reset', this.handleReset);
	}

	private findFieldsets() {
		const nextSibling = this.element.nextElementSibling;
		nextSibling?.querySelectorAll('FIELDSET').forEach(element => {
			this.fieldsets.push(new DjangoFieldset(this, element as HTMLFieldSetElement));
		});
	}

	aggregateValues(): Map<string, FieldValue> {
		const data = new Map<string, FieldValue>();
		for (const fieldGroup of this.fieldGroups) {
			const val = fieldGroup.aggregateValue();
			const isMultiWidgetData = (v: unknown): v is Array<{name: string, value: string}> =>
				Array.isArray(v) && v.length > 0 && typeof v[0] === 'object' && v[0] !== null
				&& Object.keys(v[0] as object).length === 2 && 'name' in (v[0] as object) && 'value' in (v[0] as object);
			if (isMultiWidgetData(val)) {
				for (const item of val as Array<{name: string, value: string}>) {
					data.set(item.name, item.value);
				}
			} else {
				data.set(fieldGroup.name, val);
			}
		}
		// hidden fields are not handled by a <div role="group">
		for (const element of this.hiddenInputFields.filter(e => e.type === 'hidden')) {
			data.set(element.name, element.value);
		}
		return data;
	}

	public get name() : string|null {
		return this.element.getAttribute('name');
	}

	public get formId() : string|null {
		return this.element.getAttribute('id');
	}

	public getAbsPath() : Path {
		return ['formset_data', ...this.path];
	}

	public getDataValue(path: Path, source: string) : any {
		if (path[0] !== '')
			return this.formset.getDataValue(path);

		// path is relative, so use the source path to the form's path
		const absPath = source.includes('.') ? source.split('.') : [...this.path];
		const relPath = path.filter(part => part !== '');
		if (source.includes('.')) {
			const delta = path.length - relPath.length + Number(source.endsWith('.'));
			absPath.splice(absPath.length - delta);
		}
		absPath.push(...relPath);
		return this.formset.getDataValue(absPath);
	}

	public setFieldValue(fieldName: string, value: any) {
		const fieldGroup = this.fieldGroups.find(group => group.name === fieldName);
		if (fieldGroup) {
			fieldGroup.setFieldValue(value);
		} else if (this.element.elements.namedItem(fieldName)) {
			(this.element.elements.namedItem(fieldName) as HTMLInputElement).value = value;
			this.formset.validate();
		} else {
			console.warn(`Field group '${fieldName}' not found.`);
		}
	}

	public updateOperability(...args: any[]) {
		this.fieldsets.forEach(fieldset => fieldset.updateOperability(...args));
		this.fieldGroups.forEach(fieldGroup => fieldGroup.updateOperability(...args));
	}

	setSubmitted() {
		this.fieldGroups.forEach(fieldGroup => fieldGroup.setSubmitted());
		this.element.dispatchEvent(new Event('submitted'));
	}

	validate() : boolean {
		return this.formset.validate();
	}

	isValid = () : boolean => {
		if (this.element.noValidate || this.isTransient)
			return true;
		let isValid = true;
		for (const fieldGroup of this.fieldGroups) {
			isValid = fieldGroup.setValidationError() && isValid;
		}
		return isValid;
	};

	checkValidity() {
		if (this.element.noValidate || this.isTransient)
			return true;
		return this.element.checkValidity();
	}

	reportValidity() {
		if (this.element.noValidate || this.isTransient)
			return;
		// check if the form is actually visible, otherwise the browser complains with:
		// "An invalid form control with name='...' is not focusable."
		let rect = this.element.getBoundingClientRect();
		if (rect.width === 0 && rect.height === 0 && !this.isValid()) {
			this.formset.forceVisibility(this);
			rect = this.element.getBoundingClientRect();
		}
		if (rect.width !== 0 || rect.height !== 0) {
			this.element.reportValidity();
		}
	}

	clearCustomErrors() {
		while (this.errorList && this.errorList.lastChild) {
			this.errorList.removeChild(this.errorList.lastChild);
		}
	}

	resetToInitial() {
		this.element.reset();
	}

	private handleSubmit = (event: Event) => {
		if (event.target instanceof HTMLFormElement && event.target.method === 'dialog') {
			this.setSubmitted();
			return;
		}
		event.preventDefault();
	};

	private handleReset = () => {
		for (const fieldGroup of this.fieldGroups) {
			fieldGroup.resetToInitial();
		}
	};

	toggleForRemoval(remove: boolean) {
		this.markedForRemoval = remove;
		for (const fieldGroup of this.fieldGroups) {
			if (remove) {
				fieldGroup.resetToInitial();
				fieldGroup.disableAllFields();
			} else {
				fieldGroup.reenableAllFields();
			}
		}
	}

	reportCustomErrors(errors: Record<string, Array<string>>) {
		this.clearCustomErrors();
		const nonFieldErrors = errors[NON_FIELD_ERRORS];
		if (this.errorList && Array.isArray(nonFieldErrors) && this.errorPlaceholder) {
			for (const message of nonFieldErrors) {
				const item = this.errorPlaceholder.cloneNode() as Element;
				item.innerHTML = message;
				this.errorList.appendChild(item);
			}
		}
		for (const fieldGroup of this.fieldGroups) {
			const fieldErrors = errors[fieldGroup.name];
			if (Array.isArray(fieldErrors) && fieldErrors.length > 0) {
				fieldGroup.errorPlaceholder.reportCustomError(fieldErrors[0]);
			}
		}
	}

	public findFirstErrorReport() : Element|null {
		if (this.errorList?.textContent)
			return this.element;  // report a non-field error
		return this.fieldGroups.find(group => !group.isValid)?.element ?? null;
	}

	public untouch() {
		this.fieldGroups.forEach(group => group.untouch());
	}

	public setPristine() {
		this.fieldGroups.forEach(group => group.setPristine());
	}

	public get isPristine() : boolean {
		return this.fieldGroups.every(group => group.isPristine);
	}

	public disableRequiredConstraints() {
		this.fieldGroups.forEach(fieldGroup => fieldGroup.disableRequiredConstraint());
	}

	public restoreRequiredConstraints() {
		this.fieldGroups.forEach(fieldGroup => fieldGroup.restoreRequiredConstraint());
	}

	get isConnected() : Promise<boolean[]> {
		return new Promise<boolean[]>(resolve => {
			Promise.all(this.fieldGroups.map(group => group.isInitialized)).then(result => {
				this.element.dispatchEvent(new CustomEvent('django-formset-connected', {detail: {form: this}}));
				resolve(result);
			});
		});
	}
}


class DjangoFormCollection {
	protected readonly formset: DjangoFormset;
	protected readonly element: HTMLElement;
	protected readonly parent?: DjangoFormCollection;
	protected forms = Array<DjangoForm>(0);
	public formCollectionTemplate?: DjangoFormCollectionTemplate;
	public readonly children = Array<DjangoFormCollection>(0);
	public markedForRemoval = false;

	constructor(formset: DjangoFormset, element: HTMLElement, parent?: DjangoFormCollection) {
		this.formset = formset;
		this.element = element;
		this.parent = parent;
		this.findFormCollections();
	}

	private findFormCollections() {
		// find all immediate elements <django-form-collection ...> belonging to the current <django-form-collection>
		for (const childElement of DjangoFormCollection.getChildCollections(this.element)) {
			this.children.push(new DjangoFormCollection(this.formset, childElement, this));
		}
		for (const [siblingId, childElement] of DjangoFormCollection.getChildSiblingsCollections(this.element).entries()) {
			this.children.push(new DjangoFormCollectionSibling(this.formset, childElement, siblingId, this));
		}
		for (const sibling of this.children) {
			sibling.updateRemoveButtonAttrs();
		}
		this.formCollectionTemplate = DjangoFormCollectionTemplate.findFormCollectionTemplate(this.formset, this.element, this);
	}

	public assignForms(forms: Array<DjangoForm>) {
		// assign direct forms of this collection
		this.forms = forms.filter(form => this.element.contains(form.element));
		for (const formCollection of this.children) {
			// but filter out forms that belong to child collections
			this.forms = this.forms.filter(form => !formCollection.element.contains(form.element));
			formCollection.assignForms(forms);
		}
	}

	public updateRemoveButtonAttrs() {}

	protected disconnect() {
		this.forms.forEach(form => this.formset.removeForm(form));
		this.children.forEach(child => child.disconnect());
		this.formCollectionTemplate?.disconnect();
		this.element.remove();
	}

	protected toggleForRemoval(remove: boolean) {
		this.markedForRemoval = remove;
		for (const form of this.forms) {
			form.toggleForRemoval(remove);
		}
		for (const formCollection of this.children) {
			formCollection.toggleForRemoval(remove);
		}
		if (this.formCollectionTemplate) {
			this.formCollectionTemplate.markedForRemoval = remove;
		}
		this.element.classList.toggle('dj-marked-for-removal', this.markedForRemoval);
	}

	protected resetToInitial() : boolean {
		this.toggleForRemoval(false);
		DjangoFormCollection.resetCollectionsToInitial(this.children);
		if (this.formCollectionTemplate) {
			const prefix = this.formCollectionTemplate.prefix;
			const pathIndex = prefix === '0' ? 0 : prefix.split('.').length;
			this.children.forEach((sibling, position) => sibling.repositionForms(pathIndex, position));
		}
		return false;
	}

	public repositionSiblings() {}

	public repositionForms(pathIndex: number, pathPart: number) {
		this.forms.forEach(form => {
			form.path[pathIndex] = String(pathPart);
			form.element.setAttribute('name', form.path.join('.'));
		});
		this.children.forEach(child => child.repositionForms(pathIndex, pathPart));
	}

	public markAsFreshAndEmpty(justAdded?: boolean) {
		this.children.forEach(child => child.markAsFreshAndEmpty(justAdded));
		if (justAdded) {
			this.forms.forEach(form => {
				form.disableRequiredConstraints();
				const parentFormPath = form.path.slice(0, -1);
				this.formset.forms.forEach(siblingForm => {
					if (isEqual(siblingForm.path.slice(0, -1), parentFormPath)) {
						siblingForm.element.dispatchEvent(new CustomEvent('django-formset-connected', {detail: {form: siblingForm}}));
					}
				});
			});
		}
	}

	public restoreRequiredConstraint() {
		this.forms.forEach(form => form.restoreRequiredConstraints());
		this.children.forEach(child => child.restoreRequiredConstraint());
	}

	public get isFreshAndEmpty() : boolean {
		return this.forms.every(form => form.isPristine) && this.children.every(child => child.isFreshAndEmpty);
	}

	public removeFreshAndEmpty() {
		const children = Array.from(this.children).reverse();
		children.forEach(child => child.removeFreshAndEmpty());
	}

	public maxNumSiblingsReached(button: DjangoButton): boolean|null {
		const reached = this.formCollectionTemplate?.maxNumSiblingsReached(button) ?? null;
		return reached === null ? this.children.some(child => child.maxNumSiblingsReached(button)) : reached;
	}

	static getChildCollections(element: Element) : NodeListOf<HTMLElement>|[] {
		// traverse tree to find first occurrence of a <django-form-collection> and if so, return it with its siblings
		const wrapper = element.querySelector('django-form-collection')?.parentElement;
		return wrapper?.querySelectorAll(':scope > django-form-collection:not([sibling-position])') ?? [];
	}

	static getChildSiblingsCollections(element: Element) : NodeListOf<HTMLElement>|[] {
		// traverse tree to find first occurrence of a <django-form-collection> and if so, return it with its siblings
		const wrapper = element.querySelector('django-form-collection')?.parentElement;
		return wrapper?.querySelectorAll(':scope > django-form-collection[sibling-position]') ?? [];
	}

	static resetCollectionsToInitial(formCollections: Array<DjangoFormCollection>) {
		const removeCollections = Array<DjangoFormCollection>(0);
		for (const collection of formCollections) {
			if (collection.resetToInitial()) {
				removeCollections.push(collection);
			}
		}
		removeCollections.forEach(collection => formCollections.splice(formCollections.indexOf(collection), 1));
		formCollections.sort((l, r) => {
			return l instanceof DjangoFormCollectionSibling && r instanceof DjangoFormCollectionSibling ? l.initialPosition - r.initialPosition : 0;
		});

		// undo DOM sorting previously changed by SortableJS
		let prevElement: HTMLElement|null = null;
		for (const collection of formCollections) {
			if (collection instanceof DjangoFormCollectionSibling) {
				if (collection.initialPosition === 0) {
					collection.element.parentElement?.insertAdjacentElement('afterbegin', collection.element);
				} else {
					prevElement?.insertAdjacentElement('afterend', collection.element);
				}
				prevElement = collection.element;
			}
		}
		formCollections.forEach(collection => collection.repositionSiblings());
	}
}


class DjangoFormCollectionSibling extends DjangoFormCollection {
	public position: number;
	public readonly initialPosition: number;
	public readonly siblingId: number = 0;
	private readonly minSiblings: number = 0;
	public readonly maxSiblings: number|null = null;
	private readonly removeButton: HTMLButtonElement;
	private justAdded = false;

	constructor(formset: DjangoFormset, element: HTMLElement, siblingId: number, parent?: DjangoFormCollection) {
		super(formset, element, parent);
		const position = element.getAttribute('sibling-position');
		if (!position)
			throw new Error("Missing argument 'sibling-position' in <django-form-collection>");
		this.position = this.initialPosition = parseInt(position);
		this.siblingId = siblingId;
		const minSiblings = element.getAttribute('min-siblings');
		if (!minSiblings)
			throw new Error("Missing argument 'min-siblings' in <django-form-collection>");
		this.minSiblings = parseInt(minSiblings);
		const maxSiblings = element.getAttribute('max-siblings');
		if (maxSiblings) {
			this.maxSiblings = parseInt(maxSiblings);
		}
		const removeButton = element.querySelector(':scope > button.remove-collection');
		if (!removeButton)
			throw new Error('<django-form-collection> with siblings requires child element <button class="remove-collection">');
		this.removeButton = removeButton as HTMLButtonElement;
		this.removeButton.addEventListener('click', this.removeCollection);
	}

	private removeCollection = () => {
		const siblings = this.parent?.children ?? this.formset.formCollections;
		if (this.justAdded) {
			this.disconnect();
			siblings.splice(siblings.indexOf(this), 1);
			this.repositionSiblings();
		} else {
			this.toggleForRemoval(!this.markedForRemoval);
			this.removeButton.disabled = !this.markedForRemoval;
		}
		siblings.forEach(sibling => sibling.updateRemoveButtonAttrs());
		const formCollectionTemplate = this.parent?.formCollectionTemplate ?? this.formset.formCollectionTemplate;
		formCollectionTemplate!.updateOperability();
	};

	protected disconnect() {
		this.removeButton!.removeEventListener('click', this.removeCollection);
		super.disconnect();
	}

	public repositionSiblings() {
		const siblings = this.parent?.children ?? this.formset.formCollections;
		siblings.forEach((sibling, position) => {
			if (sibling instanceof DjangoFormCollectionSibling) {
				sibling.position = position;
				sibling.element.setAttribute('sibling-position', String(position));
			}
		});
	}

	public updateRemoveButtonAttrs() {
		if (!this.removeButton)
			return;
		const siblings = this.parent?.children ?? this.formset.formCollections;
		const numActiveSiblings = siblings.filter(s => !s.markedForRemoval).length;
		if (this.markedForRemoval) {
			if (this.maxSiblings) {
				this.removeButton.disabled = numActiveSiblings >= this.maxSiblings;
			} else {
				this.removeButton.disabled = false;
			}
		} else {
			this.removeButton.disabled = numActiveSiblings <= this.minSiblings;
		}
		this.formset.updateOperability();
	}

	public markAsFreshAndEmpty(justAdded?: boolean) {
		this.justAdded = justAdded || this.element.hasAttribute('fresh-and-empty');
		super.markAsFreshAndEmpty(this.justAdded);
	}

	public get isFreshAndEmpty() : boolean {
		return this.justAdded && super.isFreshAndEmpty;
	}

	public removeFreshAndEmpty() {
		if (!this.removeButton.disabled && this.isFreshAndEmpty) {
			this.removeCollection();
		} else {
			super.removeFreshAndEmpty();
		}
	}

	protected resetToInitial() : boolean {
		if (this.justAdded && !this.element.hasAttribute('fresh-and-empty')) {
			this.disconnect();
			return true;
		} else {
			super.resetToInitial();
			return false;
		}
	}
}


class DjangoFormCollectionTemplate implements Inducible {
	private readonly formset: DjangoFormset;
	private readonly element: HTMLTemplateElement;
	private readonly parent?: DjangoFormCollection;
	private readonly renderEmptyCollection: Function;
	private readonly addSiblingButtonPath: Path;
	private readonly induceAddSibling: Function;
	private readonly maxSiblings: number|null = null;
	private readonly baseContext = new Map<string, string>();
	public readonly prefix: string;
	public markedForRemoval = false;

	constructor(formset: DjangoFormset, element: HTMLTemplateElement, parent?: DjangoFormCollection) {
		this.formset = formset;
		this.element = element;
		this.parent = parent;
		const matches = element.innerHTML.matchAll(/\$\{([^} ]+)}/g);
		for (const match of matches) {
			this.baseContext.set(match[1], match[0]);
		}
		const prefix = element.getAttribute('prefix');
		if (!prefix)
			throw new Error('<template class="empty-collection" ...> requires attribute "prefix"');
		this.prefix = prefix;
		formset.pushTemplatePrefix(this.prefix);
		this.renderEmptyCollection = template(element.innerHTML);
		const path = this.element.getAttribute('df-induce-add-sibling')?.split(':')[0].split('.') ?? [];
		this.addSiblingButtonPath = toAbsPath(prefix.split('.'), path);
		this.induceAddSibling = this.evalInducer(element, (...args: any[]) => this.appendCollectionSibling());
		formset.registerInducer(this);
		const innerCollection = this.element.content.querySelector('django-form-collection');
		const maxSiblings = innerCollection?.getAttribute('max-siblings');
		if (maxSiblings) {
			this.maxSiblings = parseInt(maxSiblings);
		}
		if (element.hasAttribute('sortable')) {
			new Sortable(element.parentElement!, {
				animation: 150,
				handle: 'django-form-collection[sibling-position]:not(.dj-marked-for-removal) > .collection-drag-handle',
				draggable: 'django-form-collection[sibling-position]',
				selectedClass: 'selected',
				ghostClass: 'dj-ghost-collection',
				onEnd: this.resortSiblings,
			});
		}
	}

	private evalInducer(element: HTMLElement, inducer: Function) : Function {
		const attrValue = element.getAttribute('df-induce-add-sibling');
		if (!isString(attrValue))
			return () => {};
		try {
			const evalExpression = new Function('...args', `return ${parse(attrValue, {startRule: 'InduceExpression'})}`);
			return (...args: any[]) => {
				const evaluated: boolean = evalExpression.call(this, ...args);
				if (evaluated) {
					inducer(...args);
				}
				return evaluated;
			};
		} catch (error) {
			throw new Error(`Error while parsing <django-form-collection df-induce-activate="${attrValue}">: ${error}.`);
		}
	}

	private isButtonActive(path: string[], activator: Function, button?: DjangoButton, ...args: any[]): boolean {
		const basePath = this.prefix === '-' ? [] : this.prefix.split('.');
		return button instanceof DjangoButton && isEqual(toAbsPath(basePath, path), button.path) && activator(...args);
	}

	private resortSiblings = (event: SortableEvent) => {
		const oldIndex = event.oldDraggableIndex ?? NaN;
		const newIndex = event.newDraggableIndex ?? NaN;
		if (!isFinite(oldIndex) || !isFinite(newIndex) || oldIndex === newIndex)
			return;
		const siblings = this.parent?.children ?? this.formset.formCollections;
		if (siblings.at(oldIndex) instanceof DjangoFormCollectionSibling) {
			const extracted = siblings.splice(oldIndex, 1);
			siblings.splice(newIndex, 0, ...extracted);
			extracted.at(0)!.repositionSiblings();
			const pathIndex = this.prefix === '0' ? 0 : this.prefix.split('.').length;
			siblings.forEach((sibling, position) => sibling.repositionForms(pathIndex, position));
			this.formset.validate();
		}
	};

	private appendCollectionSibling() {
		const context = Object.fromEntries(this.baseContext);
		const [position, siblingId] = this.getNextPositionAndSiblingId();
		context['position'] = position.toString();
		context['siblingId'] = siblingId.toString();
		// this context rewriting is necessary to render nested templates properly.
		// the hard-coded limit of 10 nested levels should be more than anybody ever will need.
		context['position_1'] = '${position}';
		context['siblingId_1'] = '${siblingId}';
		for (let k = 1; k < 10; ++k) {
			context[`position_${k + 1}`] = `$\{position_${k}\}`;
			context[`siblingId_${k + 1}`] = `$\{siblingId_${k}\}`;
		}
		const renderedHTML = this.renderEmptyCollection(context);
		this.element.insertAdjacentHTML('beforebegin', renderedHTML);
		const newCollectionElement = this.element.previousElementSibling;
		if (!(newCollectionElement instanceof HTMLElement))
			throw new Error("Unable to insert empty <django-form-collection> element.");
		const siblings = this.parent?.children ?? this.formset.formCollections;
		const newCollectionSibling = new DjangoFormCollectionSibling(this.formset, newCollectionElement, siblingId, this.parent);
		siblings.push(newCollectionSibling);
		this.formset.findForms(newCollectionElement);
		this.formset.assignFieldsToForms(newCollectionElement);
		this.formset.assignFormsToCollections();
		this.formset.findDetachedButtons(newCollectionElement);
		this.formset.findCollectionErrorsList();
		newCollectionSibling.markAsFreshAndEmpty(true);
		this.formset.validate();
		siblings.forEach(sibling => sibling.updateRemoveButtonAttrs());
	}

	private getNextPositionAndSiblingId() {
		// look for the highest position number inside interconnected DjangoFormCollectionSiblings
		let position = -1, siblingId = -1;
		const children = this.parent ? this.parent.children : this.formset.formCollections;
		for (const sibling of children.filter(s => s instanceof DjangoFormCollectionSibling)) {
			position = Math.max(position, (sibling as DjangoFormCollectionSibling).position);
			siblingId = Math.max(siblingId, (sibling as DjangoFormCollectionSibling).siblingId);
		}
		return [position + 1, siblingId + 1];
	}

	public disconnect() {
		this.formset.popTemplatePrefix(this.prefix);
	}

	public maxNumSiblingsReached(button: DjangoButton): boolean|null {
		if (!isEqual(this.addSiblingButtonPath, button.path))
			return null;

		if (this.markedForRemoval || this.maxSiblings === null)
			return false;

		const siblings = this.parent?.children ?? this.formset.formCollections;
		const numActiveSiblings = siblings.filter(s => !s.markedForRemoval).length;
		return numActiveSiblings >= this.maxSiblings;
	}

	updateOperability(button?: DjangoButton, ...args: any[]) {
		if (button instanceof DjangoButton) {
			this.induceAddSibling(button, ...args);
		}
	}

	forceVisibility(formElement: HTMLFormElement) {}

	static findFormCollectionTemplate(formset: DjangoFormset, element: Element, formCollection?: DjangoFormCollection) : DjangoFormCollectionTemplate|undefined {
		const templateElement = element.querySelector(':scope > .collection-siblings > template.empty-collection') as HTMLTemplateElement;
		if (templateElement) {
			const formCollectionTemplate = new DjangoFormCollectionTemplate(formset, templateElement as HTMLTemplateElement, formCollection);
			return formCollectionTemplate;
		}
	}
}


export class DjangoFormset implements DjangoFormset {
	private readonly element: DjangoFormsetElement;
	public readonly buttons = Array<DjangoButton>(0);
	public readonly forms = Array<DjangoForm>(0);
	private readonly inducers = Array<Inducible>(0);
	private readonly CSRFToken: string|null;
	public readonly formCollections = Array<DjangoFormCollection>(0);
	private errorList: HTMLUListElement|null = null;
	private errorPlaceholder: HTMLLIElement|null = null;
	public readonly collectionErrorsList = new Map<string, HTMLUListElement>();
	public formCollectionTemplate?: DjangoFormCollectionTemplate;
	private readonly abortController = new AbortController;
	private readonly emptyCollectionPrefixes = Array<string>(0);
	private data?: object;
	private extraData: object = {};

	constructor(formset: DjangoFormsetElement) {
		this.element = formset;
		this.parseWithholdFeedback();
		this.CSRFToken = this.element.getAttribute('csrf-token');
	}

	connectedCallback() {
		this.findErrorsPlaceholder();
		this.findForms();
		this.findFormCollections();
		this.findCollectionErrorsList();
		this.assignFieldsToForms();
		this.assignFormsToCollections();
		this.findDetachedButtons();
		this.formCollections.forEach(collection => collection.markAsFreshAndEmpty());
		this.extraData = JSON.parse(this.element.dataset.extra ? this.element.dataset.extra : '{}');
		Promise.all(this.forms.map(form => form.isConnected)).then(() => {
			this.validate();
			this.element.dispatchEvent(new CustomEvent('django-formset-connected', {detail: {formset: this}}));
		});
	}

	get endpoint(): string {
		return this.element.getAttribute('endpoint') ?? '';
	}

	get forceSubmission(): Boolean {
		return this.element.hasAttribute('force-submission');
	}

	private parseWithholdFeedback() {
		const withholdFeedback = this.element.getAttribute('withhold-feedback')?.split(' ') ?? [];
		const feedbackClasses = new Set(['dj-feedback-errors', 'dj-feedback-warnings', 'dj-feedback-success']);
		for (const wf of withholdFeedback) {
			switch (wf.toLowerCase()) {
				case 'messages':
					break;
				case 'errors':
					feedbackClasses.delete('dj-feedback-errors');
					break;
				case 'warnings':
					feedbackClasses.delete('dj-feedback-warnings');
					break;
				case 'success':
					feedbackClasses.delete('dj-feedback-success');
					break;
				default:
					throw new Error(`Unknown value in <django-formset withhold-feedback="${wf}">.`);
			}
		}
		feedbackClasses.forEach(feedbackClass => this.element.classList.add(feedbackClass));
	}

	public pushTemplatePrefix(prefix: string) {
		this.emptyCollectionPrefixes.push(prefix);
	}

	public popTemplatePrefix(prefix: string) {
		const index = this.emptyCollectionPrefixes.indexOf(prefix);
		if (index >= 0) {
			this.emptyCollectionPrefixes.splice(index, 1);
		}
	}

	public assignFieldsToForms(parentElement?: Element) {
		parentElement = parentElement ?? this.element;
		for (const fieldElement of parentElement.querySelectorAll('INPUT, SELECT, TEXTAREA, BUTTON')) {
			const formId = fieldElement.getAttribute('form');
			if (!formId)
				continue;
			const djangoForms = this.forms.filter(form => form.formId && form.formId === formId);
			if (djangoForms.length < 1)
				continue;
			if (djangoForms.length > 1)
				throw new Error(`More than one form has id="${formId}"`);
			const djangoForm = djangoForms[0];
			if (fieldElement instanceof HTMLInputElement && fieldElement.type === 'hidden') {
				if (!djangoForm.hiddenInputFields.includes(fieldElement)) {
					djangoForm.hiddenInputFields.push(fieldElement);
				}
			} else if (fieldElement instanceof HTMLButtonElement) {
				if (fieldElement.hasAttribute('df-click') && fieldElement.form === djangoForm.element) {
					const button = new DjangoButton(djangoForm.formset, fieldElement, [...djangoForm.path, fieldElement.name]);
					this.buttons.push(button);
				}
			} else {
				const fieldGroupElement = fieldElement.closest('[role="group"]');
				if (fieldGroupElement && !djangoForm.fieldGroups.find(fg => fg.element === fieldGroupElement)) {
					const fieldGroup = new FieldGroup(djangoForm, fieldGroupElement as HTMLElement);
					djangoForm.fieldGroups.push(fieldGroup);
				}
			}
		}
	}

	private findErrorsPlaceholder() {
		const placeholder = this.element.querySelector(':scope > .dj-form-errors > ul.dj-errorlist > li.dj-placeholder');
		if (placeholder) {
			this.errorList = placeholder.parentElement as HTMLUListElement;
			this.errorPlaceholder = this.errorList.removeChild(placeholder) as HTMLLIElement;
		}
	}

	public findForms(parentElement?: Element) {
		parentElement = parentElement ?? this.element;
		for (const element of parentElement.getElementsByTagName('FORM')) {
			const form = new DjangoForm(this, element as HTMLFormElement);
			this.forms.push(form);
		}
		this.checkForUniqueness();
	}

	private checkForUniqueness() {
		const forms = this.forms.filter(form => !form.isTransient);
		if (forms.length === 1)
			return;
		const formNames = Array<string>();
		forms.forEach((form, counter) => {
			if (counter === 0) {
				if (form.name) {
					formNames.push(form.name);
				}
			} else {
				if (!form.name)
					throw new Error("Multiple <form>-elements in a <django-formset> require a unique name each.");
				if (form.name in formNames)
					throw new Error(`Duplicate name "${form.name}" used in multiple forms of same <django-formset>.`);
				formNames.push(form.name);
			}
		});
	}

	private findFormCollections() {
		// find all immediate elements <django-form-collection ...> belonging to the current <django-formset>
		for (const element of DjangoFormCollection.getChildCollections(this.element)) {
			this.formCollections.push(new DjangoFormCollection(this, element));
		}
		for (const [siblingId, element] of DjangoFormCollection.getChildSiblingsCollections(this.element).entries()) {
			this.formCollections.push(new DjangoFormCollectionSibling(this, element, siblingId));
		}
		this.formCollections.forEach(collection => collection.updateRemoveButtonAttrs());
		this.formCollectionTemplate = DjangoFormCollectionTemplate.findFormCollectionTemplate(this, this.element);
	}

	public findCollectionErrorsList() {
		// find all elements <any class="dj-collection-errors"> belonging to the current <django-formset>
		this.collectionErrorsList.clear();
		for (const element of this.element.getElementsByClassName('dj-collection-errors')) {
			const prefix = element.getAttribute('prefix') ?? '';
			const ulElement = element.querySelector('ul.dj-errorlist') as HTMLUListElement;
			this.collectionErrorsList.set(prefix, ulElement);
		}
	}

	public findDetachedButtons(parentElement?: Element) {
		parentElement = parentElement ?? this.element;
		for (const element of parentElement.getElementsByTagName('BUTTON')) {
			if (element.hasAttribute('df-click')) {
				const buttonElement = element as HTMLButtonElement;
				if (!this.buttons.find(button => button.element === buttonElement)) {
					const path = buttonElement.name ? buttonElement.name.split('.') : [];
					this.buttons.push(new DjangoButton(this, buttonElement, path));
				}
			}
		}
	}

	public assignFormsToCollections() {
		this.formCollections.forEach(collection => collection.assignForms(this.forms));
	}

	public removeForm(form: DjangoForm) {
		this.forms.splice(this.forms.indexOf(form), 1);
	}

	private removeFreshCollections() {
		const formCollections = Array.from(this.formCollections).reverse();
		formCollections.forEach(collection => collection.removeFreshAndEmpty());
	}

	public aggregateValues() {
		this.data = {};
		for (const form of this.forms) {
			setDataValue(this.data, form.getAbsPath(), Object.fromEntries(form.aggregateValues()));
		}
	}

	public updateOperability(...args: any[]) {
		for (const form of this.forms) {
			if (form.markedForRemoval)
				continue;
			form.updateOperability(...args);
		}
		this.buttons.forEach(button => button.updateOperability(...args));
		this.inducers.forEach(inducer => inducer.updateOperability(...args));
	}

	public forceVisibility(form: DjangoForm) {
		this.inducers.forEach(inducer => inducer.forceVisibility(form.element));
	}

	public registerInducer(inducer: Inducible) {
		this.inducers.push(inducer);
	}

	public validate() : boolean {
		let isValid = true;
		for (const form of this.forms) {
			isValid = (form.markedForRemoval || form.checkValidity()) && isValid;
		}
		for (const button of this.buttons) {
			button.autoDisable(isValid);
		}
		this.aggregateValues();
		this.updateOperability();
		return isValid;
	}

	public buildBody() : Object {
		let dataValue: any;
		// Build `body`-Object recursively.
		// Deliberately ignore type-checking, because `body` must be built as POJO to be JSON serializable.
		function extendBody(entry: any, relPath: Path) {
			if (relPath.length === 1) {
				// the leaf object
				if (Array.isArray(entry)) {
					if (dataValue && !entry.includes(dataValue)) {
						entry.push(dataValue);
					}
				} else {
					entry[relPath[0]] = dataValue ?? [];
				}
				return;
			}
			if (isNaN(parseInt(relPath[1]))) {
				const innerObject = entry[relPath[0]] ?? {};
				extendBody(innerObject, relPath.slice(1));
				const index = parseInt(relPath[0]);
				if (isNaN(index)) {
					entry[relPath[0]] = innerObject;
				} else {
					entry[index] = {...entry[index], ...innerObject};
				}
			} else {
				if (Array.isArray(entry))
					throw new Error("Invalid form structure: Contains nested arrays.");
				const innerArray = entry[relPath[0]] ?? [];
				if (!Array.isArray(innerArray))
					throw new Error("Invalid form structure: Inner array is missing.");
				extendBody(innerArray, relPath.slice(1));
				entry[relPath[0]] = innerArray;
			}
		}

		if (this.data === undefined) {
			// submit an untouched formset
			this.aggregateValues();
		}

		// Build a nested data structure (body) reflecting the shape of collections and forms
		const body = {formset_data: Array.isArray((this.data as any)['formset_data']) ? [] : {}};

		// 1. extend body with empty arrays from Form Collections with siblings
		for (const prefix of this.emptyCollectionPrefixes) {
			const absPath = ['formset_data', ...prefix.split('.')];
			dataValue = getDataValue(body, absPath);
			extendBody(body, absPath);
		}

		// 2. iterate over all forms and fill the data structure with content
		for (const [index, form] of this.forms.entries()) {
			if (form.isTransient) {
				continue;
			} else if (index === 0 && !form.name) {
				// a single form, which doesn't have a name
				const formsetData = Object.fromEntries(form.aggregateValues());
				Object.assign(body['formset_data'], formsetData);
			} else {
				const absPath = form.getAbsPath();
				dataValue = getDataValue(this.data, absPath);
				if (form.markedForRemoval) {
					dataValue[MARKED_FOR_REMOVAL] = true;
				}
				extendBody(body, absPath);
			}
		}

		// 3. extend data structure with extra data, for instance from buttons
		return body;
	}

	async submit(extraData?: Object) : Promise<Response|undefined> {
		let formsAreValid = true;
		this.setSubmitted();
		if (!this.forceSubmission) {
			for (const form of this.forms) {
				if (form.markedForRemoval || form.isTransient)
					continue;
				formsAreValid = form.isValid() && formsAreValid;
			}
		}
		if (formsAreValid) {
			if (!this.endpoint)
				throw new Error("<django-formset> requires attribute 'endpoint=\"server endpoint\"' for submission");
			this.removeFreshCollections();
			const body = Object.assign(
				{extra_data: Object.assign({}, this.extraData, extraData)}, this.buildBody()
			);
			try {
				const headers = new Headers();
				headers.append('Accept', 'application/json');
				headers.append('Content-Type', 'application/json');
				if (this.CSRFToken) {
					headers.append('X-CSRFToken', this.CSRFToken);
				}
				const response = await fetch(this.endpoint, {
					method: 'POST',
					headers: headers,
					body: JSON.stringify(body),
					signal: this.abortController.signal,
				} as RequestInit);
				switch (response.status) {
					case 200:
						this.clearErrors();
						this.forms.forEach(form => form.element.dispatchEvent(new Event('submitted')));
						return response;
					case 422:
						this.clearErrors();
						const body = await response.clone().json();
						this.reportErrors(body);
						return response;
					default:
						console.warn(`Unknown response status: ${response.status}`);
						this.clearErrors();
						this.buttons.forEach(button => button.restoreToInitial());
						return response;
				}
			} catch (error) {
				this.clearErrors();
				this.buttons.forEach(button => button.restoreToInitial());
				alert(error);
			}
		} else {
			this.clearErrors();
			this.forms.forEach(form => form.reportValidity());
		}
	}

	async prefillPartial(pk: string, path: Path) : Promise<Response|undefined> {
		if (!this.endpoint)
			throw new Error("<django-formset> requires attribute 'endpoint=\"server endpoint\"' for submission");
		try {
			const query = new URLSearchParams({pk, path: path.join('.')});
			const headers = new Headers();
			headers.append('Accept', 'application/json');
			const response = await fetch(`${this.endpoint}?${query.toString()}`, {headers});
			switch (response.status) {
				case 200:
					this.clearErrors();
					const formData = await response.json();
					const form = this.forms.find(form => isEqual(form.path, path));
					if (form?.element) {
						for (const [name, value] of Object.entries(getDataValue(formData, path, {}))) {
							const fieldElement = form.element.elements.namedItem(name);
							if ((isString(value) || isFinite(value)) && (
								fieldElement instanceof HTMLInputElement || fieldElement instanceof HTMLSelectElement || fieldElement instanceof HTMLTextAreaElement
							)) {
								fieldElement.value = value as string;
							}
						}
					}
					return response;
				default:
					console.warn(`Unknown response status: ${response.status}`);
					this.clearErrors();
					this.buttons.forEach(button => button.restoreToInitial());
					return response;
			}
		} catch (error) {
			this.clearErrors();
			this.buttons.forEach(button => button.restoreToInitial());
			alert(error);
		}
	}

	async submitPartial(path: Path, extraData?: Object) : Promise<Response|undefined> {
		if (!this.endpoint)
			throw new Error("<django-formset> requires attribute 'endpoint=\"server endpoint\"' for submission");
		const invalidForms = this.forms.filter(form => {
			if (compareArrays(path, form.path)) {
				form.setSubmitted();
				return !form.isValid();
			}
		});
		if (!this.forceSubmission && invalidForms.length > 0) {
			this.clearErrors();
			invalidForms.forEach(form => form.reportValidity());
			return;
		}
		const fullPath = ['formset_data', ...path];
		const body = setDataValue(
			{extra_data: Object.assign({}, this.extraData, extraData)},
			fullPath, getDataValue(this.buildBody(), fullPath)
		);
		try {
			const headers = new Headers();
			headers.append('Accept', 'application/json');
			headers.append('Content-Type', 'application/json');
			if (this.CSRFToken) {
				headers.append('X-CSRFToken', this.CSRFToken);
			}
			const response = await fetch(this.endpoint, {
				method: 'PATCH',
				headers: headers,
				body: JSON.stringify(body),
			});
			switch (response.status) {
				case 200:
					this.clearErrors();
					this.forms.filter(form => isEqual(form.path, path)).forEach(form => {
						form.element.dispatchEvent(new Event('submitted'))
					});
					return response;
				case 422:
					this.clearErrors();
					const body = await response.clone().json();
					this.reportErrors(body);
					return response;
				default:
					console.warn(`Unknown response status: ${response.status}`);
					this.clearErrors();
					this.buttons.forEach(button => button.restoreToInitial());
					return response;
			}
		} catch (error) {
			this.clearErrors();
			this.buttons.forEach(button => button.restoreToInitial());
			alert(error);
		}
	}

	async deletePartial(path: Path, pk: string) : Promise<Response|undefined> {
		if (!this.endpoint)
			throw new Error("<django-formset> requires attribute 'endpoint=\"server endpoint\"' for submission");
		try {
			const query = new URLSearchParams({pk, path: path.join('.')});
			const headers = new Headers();
			if (this.CSRFToken) {
				headers.append('X-CSRFToken', this.CSRFToken);
			}
			const response = await fetch(`${this.endpoint}?${query.toString()}`, {
				method: 'DELETE',
				headers,
			});
			switch (response.status) {
				case 204:
					this.clearErrors();
					return response;
				default:
					console.warn(`Unknown response status: ${response.status}`);
					this.clearErrors();
					this.buttons.forEach(button => button.restoreToInitial());
					return response;
			}
		} catch (error) {
			this.clearErrors();
			this.buttons.forEach(button => button.restoreToInitial());
			alert(error);
		}
	}

	private reportErrors(body: any) {
		console.info("Response from server:", body);
		for (const form of this.forms) {
			const errors = form.name ? getDataValue(body, form.name.split('.'), null) : body;
			if (!isEmpty(errors)) {
				form.reportCustomErrors(errors);
				form.reportValidity();
			} else {
				form.clearCustomErrors();
			}
		}
		for (const [prefix, ulElement] of this.collectionErrorsList) {
			let path = prefix ? prefix.split('.') : [];
			path = [...path, '0', COLLECTION_ERRORS];
			for (const errorText of getDataValue(body, path, [])) {
				const placeholder = document.createElement('li');
				placeholder.classList.add('dj-placeholder');
				placeholder.innerText = errorText;
				ulElement.appendChild(placeholder);
			}
		}
		if (this.errorList && this.errorPlaceholder && Array.isArray(body[NON_FIELD_ERRORS])) {
			for (const message of body[NON_FIELD_ERRORS]) {
				const item = this.errorPlaceholder.cloneNode() as HTMLLIElement;
				item.innerHTML = message;
				this.errorList.appendChild(item);
			}
		}
	}

	public resetToInitial() {
		DjangoFormCollection.resetCollectionsToInitial(this.formCollections);
		this.forms.forEach(form => form.resetToInitial());
		this.validate();
	}

	/**
	 * Abort the current actions.
	 */
	public abort() {
		for (const button of this.buttons) {
			button.abortAction();
		}
		this.abortController.abort();
	}

	private setSubmitted() {
		for (const form of this.forms) {
			form.setSubmitted();
		}
	}

	public getDataValue(path: Path) : string|undefined {
		let j = 1, k = 1;
		const slicedPath = ['formset_data', path[0]];
		while (k <= path.length) {
			const dataValue = getDataValue(this.data, slicedPath);
			if (dataValue === undefined) {
				slicedPath[j] += `.${path[k]}`;
				++k;
				continue;
			}
			if (k === path.length) {
				return dataValue;
			}
			slicedPath.push(path[k]);
			++j; ++k;
		}
	}

	private * unroll(value: Record<string, any>) : Generator<[string[], string|undefined, any]> {
		for (const [key1, val1] of Object.entries(value)) {
			if (isPlainObject(val1)) {
				for (const [path, key2, val2] of this.unroll(val1 as Record<string, any>)) {
					yield [[key1, ...path], key2, val2];
				}
			} else if (isString(val1) || isFinite(val1)) {
				yield [[], key1, val1];
			} else {
				yield [[], undefined, undefined];
			}
		}
	}

	public setFieldValue(path: Path, value: FieldValue) {
		if (isString(value) || isFinite(value)) {
			const formPath = path.slice(0, -1);
			const fieldName = path.at(-1);
			const destForm = this.forms.find(form => isEqual(form.path, formPath));
			if (fieldName && destForm) {
				destForm.setFieldValue(fieldName, value);
			}
		} else {
			for (const [valuePath, fieldName, fieldValue] of this.unroll(value as Record<string, any>)) {
				const destForm = this.forms.find(form => isEqual(form.path, [...path, ...valuePath]));
				if (fieldName && destForm) {
					destForm.setFieldValue(fieldName, fieldValue);
				}
			}
		}
	}

	public setExtraData(path: Path, value: any) {
		setDataValue(this.extraData, path, value);
	}

	public findFirstErrorReport() : Element|null {
		for (const form of this.forms) {
			const errorReportElement = form.findFirstErrorReport();
			if (errorReportElement)
				return errorReportElement;
		}
		return null;
	}

	public maxNumSiblingsReached(button: DjangoButton): boolean|null {
		const reached = this.formCollectionTemplate?.maxNumSiblingsReached(button) ?? null;
		return reached === null ? this.formCollections.some(collection => collection.maxNumSiblingsReached(button)) : reached;
	}

	clearErrors() {
		for (const form of this.forms) {
			form.clearCustomErrors();
		}
		for (const ulElement of this.collectionErrorsList.values()) {
			while (ulElement.firstElementChild) {
				ulElement.removeChild(ulElement.firstElementChild);
			}
		}
		if (this.errorList) {
			this.errorList.replaceChildren();
		}
	}
}


const FS = Symbol('DjangoFormset');

export class DjangoFormsetElement extends HTMLElement {
	private readonly [FS]: DjangoFormset;  // hides internal implementation

	constructor() {
		super();
		this[FS] = new DjangoFormset(this);
	}

	static get observedAttributes() {
		return ['endpoint', 'withhold-feedback', 'force-submission'];
	}

	connectedCallback() {
		this[FS].connectedCallback();
	}

	async submit(data?: Object) : Promise<Response|undefined> {
		return this[FS].submit(data);
	}

	async abort() {
		return this[FS].abort();
	}

	async reset() {
		return this[FS].resetToInitial();
	}
}
