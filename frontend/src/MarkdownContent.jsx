import ReactMarkdown from 'react-markdown';
import rehypeHighlight from 'rehype-highlight';
import rehypeSlug from 'rehype-slug';
import 'highlight.js/styles/github.css';

export default function MarkdownContent({ content }) {
  return <ReactMarkdown rehypePlugins={[rehypeSlug, rehypeHighlight]}>{content}</ReactMarkdown>;
}
