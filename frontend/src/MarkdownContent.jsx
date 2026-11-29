import ReactMarkdown from 'react-markdown';
import rehypeHighlight from 'rehype-highlight';
import rehypeSlug from 'rehype-slug';
import 'highlight.js/styles/github.css';

function rehypeDictionaryWords() {
  return tree => {
    const visit = node => {
      if (!node.children || (node.type === 'element' && ['a', 'code', 'pre'].includes(node.tagName))) return;

      node.children = node.children.flatMap(child => {
        if (child.type !== 'text') {
          visit(child);
          return child;
        }

        return child.value.split(/([A-Za-z]+(?:['’][A-Za-z]+)*)/g).filter(Boolean).map(part => (
          /^[A-Za-z]+(?:['’][A-Za-z]+)*$/.test(part)
            ? {
              type: 'element',
              tagName: 'button',
              properties: {
                type: 'button',
                className: ['dictionary-word'],
                'data-word': part,
                ariaLabel: `Look up ${part}`
              },
              children: [{ type: 'text', value: part }]
            }
            : { type: 'text', value: part }
        ));
      });
    };

    visit(tree);
  };
}

export default function MarkdownContent({ content, dictionaryWords = false }) {
  const rehypePlugins = dictionaryWords
    ? [rehypeSlug, rehypeHighlight, rehypeDictionaryWords]
    : [rehypeSlug, rehypeHighlight];

  return <ReactMarkdown rehypePlugins={rehypePlugins}>{content}</ReactMarkdown>;
}
