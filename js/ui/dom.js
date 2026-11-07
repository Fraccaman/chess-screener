export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

export const pieceSrc = p => `assets/pieces/${p}.svg`;

/** Creates an element with properties (className, title, dataset, ...) and children. */
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  const { dataset, ...rest } = props;
  Object.assign(el, rest);
  if (dataset) Object.assign(el.dataset, dataset);
  el.append(...children);
  return el;
}

export const pieceImg = p => h('img', { src: pieceSrc(p), alt: p });

/** Resolves after the browser has had a chance to paint. */
export const nextFrame = () => new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));
