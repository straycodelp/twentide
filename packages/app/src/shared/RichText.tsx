// An entry's text with its bold, lists and tables.
import { cn } from '../ui/cn.ts';
import { readBlocks, type Block, type Span } from './rich-text.ts';

export function RichText({ text, className }: { readonly text: string, readonly className?: string }) {
  return (
    <div className={cn('flex flex-col gap-2 leading-relaxed', className)}>
      {readBlocks(text).map((block, i) => <Drawn key={i} block={block} />)}
    </div>
  );
}

function Spans({ spans }: { readonly spans: readonly Span[] }) {
  return spans.map(({ text, bold, italic }, i) => {
    const inner = italic ? <em key={i}>{text}</em> : text;
    return bold ? <strong key={i} className="font-semibold text-foreground">{inner}</strong> : inner;
  });
}

function Drawn({ block }: { readonly block: Block }) {
  switch (block.kind) {
    case 'heading':
      return <p className="m-0 font-serif text-base font-semibold text-foreground"><Spans spans={block.spans} /></p>;
    case 'paragraph':
      return <p className="m-0"><Spans spans={block.spans} /></p>;
    case 'list': {
      const items = block.items.map((spans, i) => <li key={i}><Spans spans={spans} /></li>);
      return block.ordered ? <ol className="m-0 list-decimal pl-5">{items}</ol> : <ul className="m-0 list-disc pl-5">{items}</ul>;
    }
    case 'table':
      return (
        // A wide table scrolls by itself, not the page.
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr>{block.head.map((spans, i) => <th key={i} scope="col" className="border-b border-border py-1 pr-3 font-semibold text-foreground"><Spans spans={spans} /></th>)}</tr>
            </thead>
            <tbody>
              {block.rows.map((row, i) => (
                <tr key={i}>{row.map((spans, j) => <td key={j} className="border-b border-border/60 py-1 pr-3 align-top"><Spans spans={spans} /></td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
      );
  }
}
