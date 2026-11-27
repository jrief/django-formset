type JSONValue = string|number|boolean|null|Array<JSONValue>|{[key: string]: JSONValue};
type Path = Array<string>;
type FieldElement = HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement;
type FieldValue = string|Record<string, any>|Array<string|Object>;

interface DjangoButton {
	element: HTMLButtonElement;
	path: Path;
}

interface DjangoFormset {
	endpoint: string;
	CSRFToken?: string;
	buttons: Array<DjangoButton>;
	assignDetachedButtons(element: Element): void;
	registerInducer(inducer: Inducible): void;
	updateOperability(...args: any[]): void;
}

interface DjangoForm {
	formset: DjangoFormset;
	path: Path;
	setPristine(): void;
	untouch(): void;
	isValid(): boolean;
	resetToInitial(): void;
	getDataValue(path: Path) : string|null;
}

interface FieldErrorPlaceholder {
	showsError: boolean;
	reportCustomError(error: Record<string, string>): void;
	clearError(): void;
}

interface FieldGroup {
	form: DjangoForm;
	element: HTMLElement;
	errorPlaceholder: FieldErrorPlaceholder;
	touch(): void;
	validate(): void;
	inputted(): void;
}

interface OptionData {
	id: string,
	label: string,
	optgroup?: string,
	sublabel?: string,
	itemlabel?: string,
}

interface Inducible {
	updateOperability(...args: any[]): void;
	forceVisibility(formElement: HTMLFormElement): void;  // used to make a compontent visible, in case of validation errors
}
