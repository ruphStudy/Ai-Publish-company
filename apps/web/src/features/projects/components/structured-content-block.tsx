import type { StructuredContentBlock } from '../project-api';

const titledBlocks = new Set(['key_takeaway', 'tip', 'warning', 'example', 'case_study', 'checklist', 'action_plan', 'framework', 'exercise', 'reflection', 'faq', 'comparison', 'tool_recommendation', 'resource', 'cross_reference', 'expert_profile', 'chapter_summary']);
const listBlocks = new Set(['checklist', 'action_plan']);

export function StructuredContentBlockView({ block }: { block: StructuredContentBlock }) {
  const content = block.content ?? block.description ?? '';
  if (block.type === 'heading') return <h2 id={block.id}>{block.title || content}</h2>;
  if (block.type === 'quote') return <blockquote id={block.id}>{block.quoteText || content}{block.attribution ? <cite className="block">— {block.attribution}</cite> : null}</blockquote>;
  if (block.type === 'visual_placeholder') return <figure id={block.id} className="not-prose rounded-lg border border-dashed bg-muted/30 p-6 text-center text-sm text-muted-foreground" aria-label={block.visualIntent || block.purpose}><figcaption>{block.title || 'Suggested visual'}{block.visualIntent ? ` — ${block.visualIntent}` : ''}</figcaption><p className="mt-2">{block.content}</p></figure>;
  if (block.type === 'paragraph') return <p id={block.id}>{content}</p>;
  if (block.type === 'story') return <section id={block.id} className="border-l-4 border-primary/40 pl-4"><h3>{block.title || 'Story'}</h3><p>{content}</p></section>;
  if (titledBlocks.has(block.type)) {
    const structuredItems = [...(block.items ?? []), ...(block.questions ?? []), ...(block.steps ?? []), ...(block.components ?? []), ...(block.summaryItems ?? [])].map((item) => typeof item === 'string' ? item : JSON.stringify(item));
    const lines = structuredItems.length ? structuredItems : content.split('\n').map((line) => line.trim()).filter(Boolean);
    return <section id={block.id} className="not-prose my-5 rounded-lg border bg-muted/30 p-5"><h3 className="mb-2 font-semibold">{block.title || block.type.replaceAll('_', ' ')}</h3>{listBlocks.has(block.type) ? <ul className="list-disc space-y-1 pl-5">{lines.map((line, index) => <li key={index}>{line.replace(/^[-*]\s*/, '')}</li>)}</ul> : lines.map((line, index) => <p className="mb-2 last:mb-0" key={index}>{line}</p>)}</section>;
  }
  return <p id={block.id}>{content}</p>;
}
