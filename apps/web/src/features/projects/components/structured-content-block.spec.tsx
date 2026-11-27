import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { StructuredContentBlock } from '../project-api';
import { StructuredContentBlockView } from './structured-content-block';

const block = (type: StructuredContentBlock['type'], content = 'Useful content'): StructuredContentBlock => ({
  id: `block-${type}`, type, content, metadata: {}, order: 1, purpose: 'Help the reader', audienceLevel: 'all',
});

describe('StructuredContentBlockView', () => {
  it.each<StructuredContentBlock['type']>(['paragraph', 'heading', 'story', 'quote', 'key_takeaway', 'tip', 'warning', 'example', 'case_study', 'checklist', 'action_plan', 'framework', 'exercise', 'reflection', 'faq', 'comparison', 'tool_recommendation', 'resource', 'cross_reference', 'expert_profile', 'chapter_summary', 'visual_placeholder'])('renders %s blocks', (type) => {
    expect(renderToStaticMarkup(<StructuredContentBlockView block={block(type)} />)).toContain('Useful content');
  });
});
