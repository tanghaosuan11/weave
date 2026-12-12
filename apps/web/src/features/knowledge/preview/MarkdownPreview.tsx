import ReactMarkdown from "react-markdown";

export function MarkdownPreview({ text }: { text: string }) {
  if (!text.trim()) {
    return <p className="md-empty">Empty note</p>;
  }
  return (
    <div className="md-preview">
      <ReactMarkdown>{text}</ReactMarkdown>
    </div>
  );
}
