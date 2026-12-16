export function createElement(icon) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  for (const [name, value] of Object.entries({ viewBox: '0 0 24 24', width: '24', height: '24', fill: 'none', 'stroke-width': '1.5', 'aria-hidden': 'true' })) svg.setAttribute(name, value);
  const append = (parent, [tag, attrs, children = []]) => {
    const child = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [name, value] of Object.entries(attrs)) child.setAttribute(name, value);
    for (const item of children) append(child, item);
    parent.append(child);
  };
  for (const item of icon) append(svg, item);
  return svg;
}
