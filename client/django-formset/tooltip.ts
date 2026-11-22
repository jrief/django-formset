import {arrow, autoPlacement, computePosition} from '@floating-ui/dom';


export function appendTooltip(button: HTMLButtonElement) {
	const tooltipElement = document.createElement('div');
	tooltipElement.classList.add('tooltip');
	tooltipElement.innerText = button.ariaLabel ?? '';
	const arrowElement = document.createElement('div');
	arrowElement.classList.add('arrow');
	tooltipElement.appendChild(arrowElement);
	tooltipElement.style.visibility = 'hidden';
	button.insertAdjacentElement('afterbegin', tooltipElement);
	button.addEventListener('mouseleave', () => {
		Object.assign(tooltipElement.style, {visibility: 'hidden'});
	});
}


export function appearTooltip(event: MouseEvent) {
	if (!(event.target instanceof HTMLButtonElement && event.target.ariaLabel))
		return;
	const button = event.target;
	const tooltipElement = button.querySelector('.tooltip');
	const arrowElement = tooltipElement?.querySelector('.tooltip .arrow');
	if (!(tooltipElement instanceof HTMLElement && arrowElement instanceof HTMLElement))
		return;
	computePosition(event.target, tooltipElement, {
		placement: 'top',
		strategy: 'fixed',
		middleware: [arrow({element: arrowElement}), autoPlacement()],
	}).then(({x, y, placement}) => {
		Object.assign(tooltipElement!.style, {
			left: `${x}px`,
			top: `${y}px`,
			opacity: '0.75',
			visibility: 'visible',
		});
		tooltipElement.classList.add(`tooltip-${placement}`);
	});
}
