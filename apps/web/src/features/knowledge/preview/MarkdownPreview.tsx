import ReactMarkdown from "react-markdown";
import { httpAttachmentPort } from "../attachments/port";
import { useI18n } from "../../../i18n";

function resolveUrl(url?: string): string | undefined {
  if (!url) return undefined;
  return httpAttachmentPort.resolveContentUrl(url) ?? url;
}

export function MarkdownPreview({ text }: { text: string }) {
  const { t } = useI18n();
  if (!text.trim()) {
    return <p className="md-empty">{t("preview.empty")}</p>;
  }
  return (
    <div className="md-preview">
      <ReactMarkdown
        urlTransform={(url) => resolveUrl(url) ?? url}
        components={{
          img: ({ src, alt }) => (
            <img src={resolveUrl(src)} alt={alt ?? ""} loading="lazy" />
          ),
          a: ({ href, children }) => (
            <a href={resolveUrl(href) ?? href} target="_blank" rel="noreferrer">
              {children}
            </a>
          ),
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
}
