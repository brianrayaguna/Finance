import type { ComponentProps, CSSProperties } from 'react';

export type GlyphProps = Omit<ComponentProps<'svg'>, 'children'> & {
  size?: number | string;
  solid?: boolean;
};

export type Glyph = (props: GlyphProps) => React.JSX.Element;

export type NodeAttrs = {
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  fillRule?: 'evenodd' | 'nonzero';
  clipRule?: 'evenodd' | 'nonzero';
  opacity?: number;
};

export type IconNode =
  | readonly ['p', string, NodeAttrs?]
  | readonly ['c', number, number, number, NodeAttrs?]
  | readonly ['r', number, number, number, number, number?, NodeAttrs?]
  | readonly ['l', number, number, number, number, NodeAttrs?]
  | readonly ['pl', string, NodeAttrs?]
  | readonly ['pg', string, NodeAttrs?];

export type IconDef = readonly IconNode[];

function renderNode(node: IconNode, key: number) {
  switch (node[0]) {
    case 'p':
      return <path key={key} d={node[1]} {...node[2]} />;
    case 'c':
      return <circle key={key} cx={node[1]} cy={node[2]} r={node[3]} {...node[4]} />;
    case 'r':
      return <rect key={key} x={node[1]} y={node[2]} width={node[3]} height={node[4]} rx={node[5]} {...node[6]} />;
    case 'l':
      return <line key={key} x1={node[1]} y1={node[2]} x2={node[3]} y2={node[4]} {...node[5]} />;
    case 'pl':
      return <polyline key={key} points={node[1]} {...node[2]} />;
    case 'pg':
      return <polygon key={key} points={node[1]} {...node[2]} />;
  }
}

export function makeGlyph(regular: IconDef, solid?: IconDef): Glyph {
  return function MonarchGlyph({ size, solid: filled, className, style, ...rest }) {
    const nodes = filled && solid ? solid : regular;
    const strokeWidth = filled && !solid ? 2.05 : 1.75;
    const cls = className ? `ico ${className}` : 'ico';
    const labelled = rest['aria-label'] !== undefined;
    const mergedStyle: CSSProperties | undefined =
      size === undefined ? style : { fontSize: size, ...style };

    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
        focusable="false"
        {...rest}
        className={cls}
        style={mergedStyle}
        aria-hidden={labelled ? undefined : true}
      >
        {nodes.map(renderNode)}
      </svg>
    );
  };
}
