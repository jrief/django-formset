import '@ungap/custom-elements';
import 'requestidlecallback';
import {DjangoFormsetElement} from './django-formset/DjangoFormset';
import {StyleHelpers} from './django-formset/helpers';

/*************************************************************************
*  Initialize the external components registry if it doesn't exist yet.
*  External scripts can push entries before or after this script loads:
*
*      window.djangoFormsetComponents = window.djangoFormsetComponents || [];
*      window.djangoFormsetComponents.push({
*          selector: 'my-custom-widget',
*          loader: (fragmentRoot) => new Promise((resolve, reject) => {
*              import('./my-widget.js').then(({MyWidget}) => {
*                  if (!window.customElements.get('my-custom-widget')) {
*                      window.customElements.define('my-custom-widget', MyWidget);
*                  }
*                  window.customElements.whenDefined('my-custom-widget').then(() => resolve());
*              }).catch(err => reject(err));
*          }),
*      });
*
*************************************************************************/
window.djangoFormsetComponents = window.djangoFormsetComponents || [];


function domLookup(fragmentRoot: Document|DocumentFragment, isTemplate: boolean=false) : Promise<void[]> {
	function defineComponent(resolve: Function, selector: string, newComponent: CustomElementConstructor, options: ElementDefinitionOptions|undefined=undefined) {
		window.customElements.whenDefined(selector).then(() => resolve());
		if (!(window.customElements.get(selector) instanceof Function)) {
			window.customElements.define(selector, newComponent, options);
		}
	}

	const promises = Array<Promise<void>>();

	// remember to always reflect imports below here also in django-formset.monolith.ts
	if (fragmentRoot.querySelector('select[is="django-selectize"]')) {
		promises.push(new Promise((resolve, reject) => {
			import('./django-formset/DjangoSelectize').then(({DjangoSelectizeElement}) => {
				defineComponent(resolve, 'django-selectize', DjangoSelectizeElement, {extends: 'select'});
			}).catch(err => reject(err));
		}));
	}
	if (fragmentRoot.querySelector('select[is="django-selectize-country"]')) {
		promises.push(new Promise((resolve, reject) => {
			import('./django-formset/DjangoSelectizeCountry').then(({CountrySelectizeElement}) => {
				defineComponent(resolve, 'django-selectize-country', CountrySelectizeElement, {extends: 'select'});
			}).catch(err => reject(err));
		}));
	}
	if (fragmentRoot.querySelector('select[is="django-dual-selector"], django-sortable-select')) {
		promises.push(new Promise((resolve, reject) => {
			import('./django-formset/DualSelector').then(({DualSelectorElement, SortableSelectElement}) => {
				Promise.all([
					window.customElements.whenDefined('django-sortable-select'),
					window.customElements.whenDefined('django-dual-selector'),
				]).then(() => resolve());
				if (!(window.customElements.get('django-sortable-select') instanceof Function)) {
					window.customElements.define('django-sortable-select', SortableSelectElement);
				}
				if (!(window.customElements.get('django-dual-selector') instanceof Function)) {
					window.customElements.define('django-dual-selector', DualSelectorElement, {extends: 'select'});
				}
			}).catch(err => reject(err));
		}));
	}
	if (fragmentRoot.querySelector('input[is="django-decimal-unit"]')) {
		promises.push(new Promise((resolve, reject) => {
			import('./django-formset/DecimalUnit').then(({DecimalUnitElement}) => {
				defineComponent(resolve, 'django-decimal-unit', DecimalUnitElement, {extends: 'input'});
			}).catch(err => reject(err));
		}));
	}
	if (fragmentRoot.querySelector('input[is="django-phone-number"]')) {
		promises.push(new Promise((resolve, reject) => {
			import('./django-formset/PhoneNumber').then(({PhoneNumberElement}) => {
				defineComponent(resolve, 'django-phone-number', PhoneNumberElement, {extends: 'input'});
			}).catch(err => reject(err));
		}));
	}
	if (fragmentRoot.querySelector('input[is="django-dual-number-range"]')) {
		promises.push(new Promise((resolve, reject) => {
			import('./django-formset/NumberRange').then(({DualNumberRangeElement}) => {
				defineComponent(resolve, 'django-dual-number-range', DualNumberRangeElement, {extends: 'input'});
			}).catch(err => reject(err));
		}));
	}
	const richtextComponents = ['django-richtext', 'django-translatable-richtext'];
	if (fragmentRoot.querySelector(richtextComponents.map(rtc => `textarea[is="${rtc}"]`).join(', '))) {
		promises.push(new Promise((resolve, reject) => {
			import('./django-formset/RichtextArea').then(({RichTextAreaElement, TranslatableRichTextAreaElement}) => {
				const promises: Promise<void>[] = [];
				for (const webcomponent of richtextComponents) {
					const textareaElements = fragmentRoot.querySelectorAll(`textarea[is="${webcomponent}"]`);
					if (textareaElements.length === 0) continue;
					promises.push(window.customElements.whenDefined(webcomponent).then(() => {
						Promise.all(Array.from(textareaElements).map(textareaElement => new Promise<void>(resolve => {
							if (isTemplate || (textareaElement as any).isInitialized) {
								resolve();
							} else {
								textareaElement.addEventListener('connected', () => resolve(), {once: true});
							}
						}))).then(() => resolve());
					}));
				}
				if (!(window.customElements.get('django-richtext') instanceof Function)) {
					window.customElements.define('django-richtext', RichTextAreaElement, {extends: 'textarea'});
				}
				if (!(window.customElements.get('django-translatable-richtext') instanceof Function)) {
					window.customElements.define('django-translatable-richtext', TranslatableRichTextAreaElement, {extends: 'textarea'});
				}
				Promise.all(promises).then(() => resolve());
			}).catch(err => reject(err));
		}));
	}
	if (fragmentRoot.querySelector('input[is="django-slug"]')) {
		promises.push(new Promise((resolve, reject) => {
			import('./django-formset/DjangoSlug').then(({DjangoSlugElement}) => {
				defineComponent(resolve, 'django-slug', DjangoSlugElement, {extends: 'input'});
			}).catch(err => reject(err));
		}));
	}
	if (fragmentRoot.querySelector('django-language-chooser, [is="django-translatable-input"], [is="django-translatable-textarea"]')) {
		promises.push(new Promise((resolve, reject) => {
			import('./django-formset/DjangoTranslate').then(({LanguageChooserElement, TranslatableInputElement, TranslatableTextAreaElement}) => {
				Promise.all([
					window.customElements.whenDefined('django-language-chooser'),
					window.customElements.whenDefined('django-translatable-input'),
					window.customElements.whenDefined('django-translatable-textarea'),
				]).then(() => resolve());
				if (!(window.customElements.get('django-language-chooser') instanceof Function)) {
					window.customElements.define('django-language-chooser', LanguageChooserElement);
				}
				if (!(window.customElements.get('django-translatable-input') instanceof Function)) {
					window.customElements.define('django-translatable-input', TranslatableInputElement, {extends: 'input'});
				}
				if (!(window.customElements.get('django-translatable-textarea') instanceof Function)) {
					window.customElements.define('django-translatable-textarea', TranslatableTextAreaElement, {extends: 'textarea'});
				}
			}).catch(err => reject(err));
		}));
	}
	if (fragmentRoot.querySelector('input[is="django-datefield"]')) {
		promises.push(new Promise((resolve, reject) => {
			import('./django-formset/DateTime').then(({DateFieldElement}) => {
				defineComponent(resolve, 'django-datefield', DateFieldElement, {extends: 'input'});
			}).catch(err => reject(err));
		}));
	}
	if (fragmentRoot.querySelector('input[is="django-datecalendar"]')) {
		promises.push(new Promise((resolve, reject) => {
			import('./django-formset/Calendar').then(({DateCalendarElement}) => {
				defineComponent(resolve, 'django-datecalendar', DateCalendarElement, {extends: 'input'});
			}).catch(err => reject(err));
		}));
	}
	if (fragmentRoot.querySelector('input[is="django-datepicker"]')) {
		promises.push(new Promise((resolve, reject) => {
			import('./django-formset/DateTime').then(({DatePickerElement}) => {
				defineComponent(resolve, 'django-datepicker', DatePickerElement, {extends: 'input'});
			}).catch(err => reject(err));
		}));
	}
	if (fragmentRoot.querySelector('input[is="django-datetimefield"]')) {
		promises.push(new Promise((resolve, reject) => {
			import('./django-formset/DateTime').then(({DateTimeFieldElement}) => {
				defineComponent(resolve, 'django-datetimefield', DateTimeFieldElement, {extends: 'input'});
			}).catch(err => reject(err));
		}));
	}
	if (fragmentRoot.querySelector('input[is="django-datetimecalendar"]')) {
		promises.push(new Promise((resolve, reject) => {
			import('./django-formset/Calendar').then(({DateTimeCalendarElement}) => {
				defineComponent(resolve, 'django-datetimecalendar', DateTimeCalendarElement, {extends: 'input'});
			}).catch(err => reject(err));
		}));
	}
	if (fragmentRoot.querySelector('input[is="django-datetimepicker"]')) {
		promises.push(new Promise((resolve, reject) => {
			import('./django-formset/DateTime').then(({DateTimePickerElement}) => {
				defineComponent(resolve, 'django-datetimepicker', DateTimePickerElement, {extends: 'input'});
			}).catch(err => reject(err));
		}));
	}
	if (fragmentRoot.querySelector('input[is="django-daterangefield"]')) {
		promises.push(new Promise((resolve, reject) => {
			import('./django-formset/DateTime').then(({DateRangeFieldElement}) => {
				defineComponent(resolve, 'django-daterangefield', DateRangeFieldElement, {extends: 'input'});
			}).catch(err => reject(err));
		}));
	}
	if (fragmentRoot.querySelector('input[is="django-daterangecalendar"]')) {
		promises.push(new Promise((resolve, reject) => {
			import('./django-formset/Calendar').then(({DateRangeCalendarElement}) => {
				defineComponent(resolve, 'django-daterangecalendar', DateRangeCalendarElement, {extends: 'input'});
			}).catch(err => reject(err));
		}));
	}
	if (fragmentRoot.querySelector('input[is="django-daterangepicker"]')) {
		promises.push(new Promise((resolve, reject) => {
			import('./django-formset/DateTime').then(({DateRangePickerElement}) => {
				defineComponent(resolve, 'django-daterangepicker', DateRangePickerElement, {extends: 'input'});
			}).catch(err => reject(err));
		}));
	}
	if (fragmentRoot.querySelector('input[is="django-datetimerangefield"]')) {
		promises.push(new Promise((resolve, reject) => {
			import('./django-formset/DateTime').then(({DateTimeRangeFieldElement}) => {
				defineComponent(resolve, 'django-datetimerangefield', DateTimeRangeFieldElement, {extends: 'input'});
			}).catch(err => reject(err));
		}));
	}
	if (fragmentRoot.querySelector('input[is="django-datetimerangecalendar"]')) {
		promises.push(new Promise((resolve, reject) => {
			import('./django-formset/Calendar').then(({DateTimeRangeCalendarElement}) => {
				defineComponent(resolve, 'django-datetimerangecalendar', DateTimeRangeCalendarElement, {extends: 'input'});
			}).catch(err => reject(err));
		}));
	}
	if (fragmentRoot.querySelector('input[is="django-datetimerangepicker"]')) {
		promises.push(new Promise((resolve, reject) => {
			import('./django-formset/DateTime').then(({DateTimeRangePickerElement}) => {
				defineComponent(resolve, 'django-datetimerangepicker', DateTimeRangePickerElement, {extends: 'input'});
			}).catch(err => reject(err));
		}));
	}
	if (fragmentRoot.querySelector('dialog[is="django-form-dialog"]')) {
		promises.push(new Promise((resolve, reject) => {
			import('./django-formset/FormDialog').then(({FormDialogElement}) => {
				defineComponent(resolve, 'django-form-dialog', FormDialogElement, {extends: 'dialog'});
			}).catch(err => reject(err));
		}));
	}
	if (fragmentRoot.querySelector('textarea[is="django-geomap"]')) {
		promises.push(new Promise((resolve, reject) => {
			import('./django-formset/GeoMap').then(({GeoMapElement}) => {
				defineComponent(resolve, 'django-geomap', GeoMapElement, {extends: 'textarea'});
			}).catch(err => reject(err));
		}));
	}
	if (fragmentRoot.querySelector('django-stepper-collection')) {
		promises.push(new Promise((resolve, reject) => {
			import('./django-formset/StepperCollection').then(({StepperCollectionElement}) => {
				defineComponent(resolve, 'django-stepper-collection', StepperCollectionElement);
			}).catch(err => reject(err));
		}));
	}

	// register external web components using the same approach
	if (fragmentRoot.querySelector('altcha-widget')) {
		promises.push(new Promise((resolve, reject) => {
			import('./django-formset/AltchaWidget').then(({amendAltchaComponent}) => {
				amendAltchaComponent(fragmentRoot, resolve);
			}).catch(err => reject(err));
		}));
	}
	for (const {selector, loader} of window.djangoFormsetComponents) {
		if (fragmentRoot.querySelector(selector)) {
			promises.push(loader(fragmentRoot));
		}
	}

	return Promise.all(promises);
}


function handleDOMLoaded() {
	const promises = Array<Promise<void[]>>();

	StyleHelpers.attachPseudoStyles();
	document.querySelectorAll('template').forEach(element => {
		if (element instanceof HTMLTemplateElement && element.content instanceof DocumentFragment) {
			promises.push(domLookup(element.content, true));
		}
	});
	promises.push(domLookup(document));

	const foundIds = new Set<string>();
	document.querySelectorAll('django-formset [id]').forEach(element => {
		const foundId = element.getAttribute('id')!;
		if (foundIds.has(foundId))
			throw new Error(`There are at least two elements with attribute id="${foundId}"`);
		foundIds.add(foundId);
	});

	Promise.all(promises).then(() => {
		window.customElements.define('django-formset', DjangoFormsetElement);
	}).catch(error => console.error(`Failed to initialize django-formset: ${error}`));
}


if (document.readyState === 'loading') {
	window.addEventListener('DOMContentLoaded', handleDOMLoaded);
} else {
	handleDOMLoaded();
}
