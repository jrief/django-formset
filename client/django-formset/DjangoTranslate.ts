import isEqual from 'lodash.isequal';
import isString from 'lodash.isstring';
import template from 'lodash.template';
import {StyleHelpers} from './helpers';
import {FieldErrorPlaceholder} from './Widget';
import {appendTooltip, appearTooltip} from './tooltip';
import styles from './DjangoTranslate.scss';


export enum State {
	UNSET,  // the user has not yet entered any value into this translation field
	FUZZY,  // the canonical value has changed since this translation was last accepted
	AUTO,  // the current value was auto-translated from the canonical value
	ACCEPTED,  // the user accepted this translation
	SET,  // the user has set a value for this translation field manually
	CANONICAL,  // the current value is the canonical value -- unique across all languages
}

type FieldEntry = {
	canonical: boolean,  // if true, this language is a candidate for the canonical value
	required: boolean,  // if true, this translation is required for the field to be valid
	dirty: boolean,  // if true, the user changed this translation since last accepted
	touched: boolean,  // if true, the user touched this translation field
	state: State,  // the current translation state of this field
	value: FieldValue,  // the actual value for the given language
}


export class DjangoTranslatable implements Inducible {
	private currentLanguageCode: string = 'xx';  // a non-existent language code to ensure that the first updateOperability() call will always trigger a swap
	private readonly inputElement: HTMLInputElement | HTMLTextAreaElement;
	private readonly wrapperElement: HTMLElement;
	private readonly fieldGroup: HTMLElement;
	private readonly getValue: () => FieldValue;
	private readonly setValue: (value: FieldValue) => void;
	private readonly initialContent: Record<string, [State, string]>;
	private readonly setAsAcceptedButton: HTMLButtonElement;
	private readonly setAsCanonicalButton: HTMLButtonElement;
	private readonly errorPlaceholder: FieldErrorPlaceholder;
	private readonly baseSelector = 'django-formset .dj-translatable-wrapper';
	private labelTemplate?: Function;
	public readonly endpoint: string | null;
	private autoTranslate: boolean = false;
	private readonly CSRFToken: string | null;
	private readonly fieldName: string;
	public readonly entries: Record<string, FieldEntry> = {};
	private readonly styleSheet: CSSStyleSheet;

	constructor(
		inputElement: HTMLInputElement | HTMLTextAreaElement,
		valueGetter?: () => FieldValue,
		valueSetter?: (value: FieldValue) => void,
	) {
		this.inputElement = inputElement;
		const wrapperElement = inputElement.closest('.dj-translatable-wrapper');
		const fieldGroup = wrapperElement?.closest('[role="group"]');
		if (!(fieldGroup instanceof HTMLElement) || !(wrapperElement instanceof HTMLElement))
			throw new Error(`Attempt to initialize ${this} without required parents`);
		this.wrapperElement = wrapperElement;
		this.fieldGroup = fieldGroup;
		this.getValue = valueGetter ? valueGetter : () => this.inputElement.value;
		this.setValue = valueSetter ? valueSetter : (value: FieldValue) => {
			this.inputElement.value = isString(value) ? value : '';
		};
		const label = inputElement.labels?.item(0) ?? null;
		if (label) {
			this.labelTemplate = template(label.innerText);
		}
		const formsetElement = inputElement.closest('django-formset');
		if (!formsetElement)
			throw new Error(`Attempt to initialize ${this} outside <django-formset>`);
		const setAsAcceptedButton = inputElement.parentElement?.querySelector(':scope > .set-as-accepted');
		const setAsCanonicalButton = inputElement.parentElement?.querySelector(':scope > .set-as-canonical');
		if (!setAsAcceptedButton || !setAsCanonicalButton)
			throw new Error(`Attempt to initialize ${this} without setAsAccepted and setAsCanonical buttons`);
		this.setAsAcceptedButton = setAsAcceptedButton as HTMLButtonElement;
		this.setAsCanonicalButton = setAsCanonicalButton as HTMLButtonElement;
		this.errorPlaceholder = new FieldErrorPlaceholder(this.inputElement);
		this.endpoint = formsetElement.getAttribute('endpoint');
		const formName = inputElement.form?.getAttribute('name') ?? '__default__';
		this.fieldName = `${formName}.${inputElement.getAttribute('name')}`;
		this.autoTranslate = this.inputElement.hasAttribute('auto-translate');
		this.CSRFToken = formsetElement.getAttribute('csrf-token');
		const initialContent = this.inputElement.dataset.content;
		if (initialContent?.startsWith('{') && initialContent?.endsWith('}')) {
			this.initialContent = JSON.parse(initialContent);
		} else {
			this.initialContent = {};
		}
		this.styleSheet = StyleHelpers.stylesAreInstalled(this.baseSelector) ?? this.transferStyles();
		this.initialize();
		this.register();
	}

	private initialize() {
		this.inputElement.dataset.canonicalLanguages?.split(',').forEach(languageCode => {
			this.updateOrCreateEntry(languageCode, {canonical: true});
		});
		this.inputElement.dataset.requiredLanguages?.split(',').forEach(languageCode => {
			this.updateOrCreateEntry(languageCode, {required: true});
		});
		Object.entries(this.initialContent).forEach(([languageCode, [state, value]]) => {
			this.updateOrCreateEntry(languageCode, {state, value});
		});
		appendTooltip(this.setAsAcceptedButton);
		this.setAsAcceptedButton.addEventListener('mouseenter', appearTooltip);
		appendTooltip(this.setAsCanonicalButton);
		this.setAsCanonicalButton.addEventListener('mouseenter', appearTooltip);
	}

	private register() {
		this.inputElement.form?.addEventListener('django-formset-connected', (event: Event) => {
			if (!(event instanceof CustomEvent))
				return;
			console.log(`DjangoTranslatable: formset connected for ${this.fieldName}`);
			const form = event.detail.form as DjangoForm;
			form.formset.registerInducer(this);
			this.currentLanguageCode = form.formset.currentLanguageCode;
			this.renderLabel(this.currentLanguageCode);
		}, {once: true});
	}

	private updateOrCreateEntry(languageCode: string, updates?: Partial<FieldEntry>) {
		const entry = this.entries[languageCode] ?? {
			canonical: false,
			required: false,
			dirty: false,
			touched: false,
			state: State.UNSET,
			value: '',
		};
		this.entries[languageCode] = {...entry, ...updates};
		return this.entries[languageCode];
	}

	private renderLabel(languageCode: string) {
		const label = this.inputElement.labels?.item(0) ?? null;
		if (this.labelTemplate && label) {
			label.innerHTML = this.labelTemplate({language: languageCode});
		}
	}

	private setAsAccepted = (event: Event) => {
		const value = this.getValue();
		if (!value || typeof value === 'object' && Object.keys(value).length === 0)
			return;

		this.updateOrCreateEntry(this.currentLanguageCode, {state: State.ACCEPTED, value});
		this.inputElement.classList.remove('dj-fuzzy-value', 'dj-auto-translated');
		this.setAsAcceptedButton.style.visibility = 'hidden';
	};

	private setAsCanonical = (event: Event) => {
		const value = this.getValue();
		if (!value || typeof value === 'object' && Object.keys(value).length === 0)
			return;

		this.updateOrCreateEntry(this.currentLanguageCode, {state: State.CANONICAL, value});
		this.inputElement.classList.add('dj-canonical-value');
		this.setAsCanonicalButton.style.visibility = 'hidden';
		Object.entries(this.entries).forEach(([language, entry]) => {
			if (language !== this.currentLanguageCode && [State.SET, State.ACCEPTED, State.CANONICAL, State.AUTO].includes(entry.state)) {
				entry.state = State.FUZZY;
			}
		});
		if (this.autoTranslate) {
			this.fetchAutoTranslations(this.currentLanguageCode, value).then(body => {
				Object.entries(body.translations).forEach(([language, translation]) => {
					if (language !== this.currentLanguageCode) {
						this.updateOrCreateEntry(language, {state: State.AUTO, value: translation});
					}
				});
			});
		}
	};

	private async fetchAutoTranslations(sourceLanguage: string, sourceText: FieldValue): Promise<Record<string, string>> {
		const endpoint = URL.parse(this.endpoint!, window.location.origin)!;
		const headers = new Headers({
			'Accept': 'application/json',
			'Content-Type': 'application/json',
			'X-Request-Source': 'AutoTranslate',
		});
		if (this.CSRFToken) {
			headers.append('X-CSRFToken', this.CSRFToken);
		}
		const targetLanguages = Object.keys(this.entries).filter(lang => lang !== sourceLanguage);
		const response = await fetch(endpoint, {
			method: 'POST',
			headers: headers,
			body: JSON.stringify({
				field_name: this.fieldName,
				source_language: sourceLanguage,
				source_text: sourceText,
				target_languages: targetLanguages,
			}),
		});
		if (!response.ok) {
			throw new Error(`Failed to fetch auto translations: ${response.status} ${response.statusText}`);
		}
		return await response.json();
	}

	private transferStyles(): CSSStyleSheet {
		const declaredStyles = document.createElement('style');
		declaredStyles.innerText = styles;
		document.head.appendChild(declaredStyles);

		this.inputElement.style.transition = 'none';  // prevent transition while pilfering styles
		let loaded = false;
		for (let index = 0; declaredStyles.sheet && index < declaredStyles.sheet.cssRules.length; index++) {
			const cssRule = declaredStyles.sheet.cssRules.item(index) as CSSStyleRule;
			const selector = cssRule.selectorText.trim();
			let extraStyles = '';
			switch (selector) {
				case this.baseSelector:
					loaded = true;
					extraStyles = StyleHelpers.extractStyles(this.inputElement, {
						'--border-style': 'border-style',
						'--border-width': 'border-width',
						'--border-radius': 'border-radius',
					});
					break;
				default:
					break;
			}
			if (extraStyles) {
				declaredStyles.sheet.insertRule(`${selector}{${extraStyles}}`, ++index);
			}
		}
		this.inputElement.style.transition = '';
		if (!loaded)
			throw new Error(`Could not load styles for ${this.baseSelector}`);
		return declaredStyles.sheet as CSSStyleSheet;
	}

	public connect() {
		// some styles change when switching light/dark mode, so we need to update them
		StyleHelpers.replaceMediaQueryStyles(
			-1,
			this.styleSheet,
			`${this.baseSelector}`,
			{
				'--border-color': 'border-color',
				'--outline': 'outline',
			},
			this.inputElement,
		);
		this.inputElement.addEventListener('change', this.changed);
		this.inputElement.addEventListener('input', this.inputted);
		this.inputElement.addEventListener('focus', this.focused);
		this.inputElement.addEventListener('blur', this.blurred);
		this.setAsAcceptedButton.addEventListener('click', this.setAsAccepted);
		this.setAsCanonicalButton.addEventListener('click', this.setAsCanonical);
	}

	public disconnect() {
		this.setAsCanonicalButton.removeEventListener('click', this.setAsCanonical);
		this.setAsAcceptedButton.removeEventListener('click', this.setAsAccepted);
		this.inputElement.removeEventListener('focus', this.focused);
		this.inputElement.removeEventListener('blur', this.blurred);
		this.inputElement.removeEventListener('input', this.inputted);
		this.inputElement.removeEventListener('change', this.changed);
	}

	public getValueAsRecord(): Record<string, [State, FieldValue]> {
		return Object.fromEntries(Object.entries(this.entries).map(([language, entry]) => {
			return [language, [entry.state, entry.value]];
		}));
	}

	private focused = (event: Event) => {
		if (this.currentLanguageCode !== 'xx') {
			this.updateOrCreateEntry(this.currentLanguageCode, {touched: true});
		}
	};

	private inputted = (event: Event) => {
		// override behavior of `DjangoFormset.inputted`
		const currentEntry = this.entries[this.currentLanguageCode];
		this.inputElement.required = currentEntry.required;
		this.inputElement.classList.remove('dj-canonical-value', 'dj-fuzzy-value', 'dj-auto-translated');
		this.setAsAcceptedButton.style.visibility = this.setAsCanonicalButton.style.visibility = 'hidden';
		const value = this.getValue();
		if (currentEntry.value === value || value === '' && !currentEntry.required) {
			currentEntry.dirty = false;  // prevent green border and tick symbol on empty input fields
			this.fieldGroup.classList.remove('dj-dirty');
			this.fieldGroup.classList.add('dj-pristine');
		} else {
			currentEntry.dirty = true;
			this.fieldGroup.classList.remove('dj-pristine');
			this.fieldGroup.classList.add('dj-dirty');
		}
		this.errorPlaceholder.clearError();
		event.stopImmediatePropagation();
	};

	private changed = () => {
		const value = this.getValue();
		console.log(`${this.fieldName} current value changed: ${value} for language ${this.currentLanguageCode}`);
		const currentEntry = this.entries[this.currentLanguageCode];
		currentEntry.state = State.SET;
		currentEntry.value = value;
	};

	private blurred = (event: Event) => {
		const currentEntry = this.entries[this.currentLanguageCode];
		if (currentEntry?.canonical && currentEntry.state === State.SET && this.getValue()) {
			this.setAsCanonicalButton.style.visibility = 'visible';
		}
	};

	updateOperability(...args: any[]) {
		if (args.length < 3 || args[1] !== 'currentLanguage' || !isString(args[2]) || this.currentLanguageCode === args[2])
			return;
		// the current active language has been changed through the LanguageChooser, swap the field's values
		let entry = this.entries[this.currentLanguageCode];
		if (entry) {
			entry.value = this.getValue();
		}
		this.currentLanguageCode = args[2];
		console.log(`${this.fieldName}: language changed to: ${this.currentLanguageCode}`);
		entry = this.updateOrCreateEntry(this.currentLanguageCode);
		this.inputElement.required = entry.required;
		this.setValue(entry.value);
		this.renderLabel(this.currentLanguageCode);
		const touched = entry.touched && this.getValue() !== '';
		if (args[0]?.element instanceof HTMLButtonElement) {
			// when using the LanguageChooser, we want to reset the submitted state of the field group,
			// otherwise the field group will remain red after a failed submission
			this.fieldGroup.classList.remove('dj-submitted');
		}
		this.fieldGroup.classList.toggle('dj-touched', touched);
		this.fieldGroup.classList.toggle('dj-untouched', !touched);
		this.fieldGroup.classList.toggle('dj-dirty', entry.dirty);
		this.fieldGroup.classList.toggle('dj-pristine', !entry.dirty);
		this.fieldGroup.classList.toggle('dj-required', entry.required);
		this.inputElement.classList.toggle('dj-canonical-language', entry.canonical);
		this.inputElement.classList.toggle('dj-canonical-value', entry.state === State.CANONICAL);
		this.inputElement.classList.toggle('dj-fuzzy-value', entry.state === State.FUZZY);
		this.inputElement.classList.toggle('dj-auto-translated', entry.state === State.AUTO);
		this.errorPlaceholder.clearError();
		if (entry.canonical && entry.value && entry.state === State.SET) {
			const otherCanonicalEntry = Object.entries(this.entries).find(([language, otherEntry]) => language !== this.currentLanguageCode && otherEntry.state === State.CANONICAL);
			this.setAsCanonicalButton.style.visibility = otherCanonicalEntry ? 'hidden' : 'visible';
			this.setAsAcceptedButton.style.visibility = 'hidden';
		} else {
			this.setAsCanonicalButton.style.visibility = 'hidden';
			this.setAsAcceptedButton.style.visibility = entry.value && [State.FUZZY, State.AUTO].includes(entry.state) ? 'visible' : 'hidden';
		}
	}

	forceVisibility(formElement: HTMLFormElement) {
	}

	checkValidity(): boolean {
		const entry = this.entries[this.currentLanguageCode];
		if (entry) {
			const value = this.getValue();
			if (!isEqual(value, entry.value)) {
				entry.value = value;
				entry.state = State.SET;
			}
		}
		return true;
	}
}


export class TranslatableInputElement extends HTMLInputElement {
	readonly #translatable: DjangoTranslatable;

	constructor() {
		super();
		this.#translatable = new DjangoTranslatable(this);
	}

	connectedCallback() {
		this.#translatable.connect();
	}

	disconnectedCallback() {
		this.#translatable.disconnect();
	}

	get valueAsRecord() : FieldValue {
		return this.#translatable.getValueAsRecord();
	}
}


export class TranslatableTextAreaElement extends HTMLTextAreaElement {
	readonly #translatable: DjangoTranslatable;

	constructor() {
		super();
		this.#translatable = new DjangoTranslatable(this);
	}

	connectedCallback() {
		this.#translatable.connect();
	}

	disconnectedCallback() {
		this.#translatable.disconnect();
	}

	get valueAsRecord() : FieldValue {
		return this.#translatable.getValueAsRecord();
	}
}


export class LanguageChooserElement extends HTMLElement implements Inducible {
	#djangoForm: DjangoForm|null = null;

	constructor() {
		super();
		this.register();
	}

	private setLanguage(languageCode: string) {
		this.querySelectorAll('[role="tab"]').forEach((element: Element) => {
			const button = element.querySelector('button') as HTMLButtonElement;
			button.setAttribute('aria-selected', (element as HTMLElement).dataset.language === languageCode ? 'true' : 'false');
		});
		this.#djangoForm!.formset.currentLanguageCode = languageCode;
	}

	private register() {
		const formElement = document.getElementById(this.getAttribute('form') ?? '');
		if (!(formElement instanceof HTMLFormElement))
			throw new Error(`${this} must be wrapped inside a <django-formset>`);
		formElement.addEventListener('django-formset-connected', (event: Event) => {
			if (!(event instanceof CustomEvent))
				return;
			const form = event.detail.form as DjangoForm;
			form.formset.registerInducer(this);
			this.#djangoForm = form;
			requestIdleCallback(() => {
				// triggers an initial updateOperability() call to set the current language on all translatable fields
				form.formset.updateOperability(this, 'currentLanguage', document.documentElement.lang);
			});
		}, {once: true});
	}

	updateOperability(...args: any[]) {
		console.log(`LanguageChooserElement: updateOperability called with args: ${args[0]}, ${args[1]}, ${args[2]}`);
		if (args.length < 3 || args[1] !== 'currentLanguage' || !isString(args[2]))
			return;
		this.setLanguage(args[2]);
		this.#djangoForm!.formset.currentLanguageCode = args[2];
	}

	forceVisibility(formElement: HTMLFormElement) {}
}
