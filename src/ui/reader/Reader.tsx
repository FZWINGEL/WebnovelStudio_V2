import React, { useEffect, useState } from "react";

export function Reader(props: { apiBaseUrl?: string; projectId?: string }): React.ReactElement {
  const [data, setData] = useState<{ chapters: Array<{ id: string; title: string; prose: string; chapter_number: number }>; omittedChapterNumbers: number[] }>({
    chapters: [],
    omittedChapterNumbers: [],
  });
  useEffect(() => {
    if (!props.projectId) return;
    void fetch(`${props.apiBaseUrl || "/api"}/projects/${props.projectId}/reader`)
      .then((r) => r.json())
      .then((json: { data: typeof data }) => setData(json.data));
  }, [props.apiBaseUrl, props.projectId]);
  const api = props.apiBaseUrl || "/api";
  return (
    <div className="rd-root">
      <header className="rd-toolbar">
        <nav className="rd-nav" aria-label="Approved chapters">
          {data.chapters.length
            ? data.chapters.map((chapter) => <a key={chapter.id} href={`#chapter-${chapter.chapter_number}`}>Ch. {chapter.chapter_number}</a>)
            : <span>No approved chapters</span>}
        </nav>
        {props.projectId ? (
          <div className="rd-export">
            <a href={`${api}/projects/${props.projectId}/export?format=markdown`}>Export markdown</a>
            <a href={`${api}/projects/${props.projectId}/export?format=txt`}>Export txt</a>
            <a href={`${api}/projects/${props.projectId}/export?format=html`}>Export html</a>
            <a href={`${api}/projects/${props.projectId}/export?format=markdown&partial=true`}>Partial export JSON</a>
          </div>
        ) : null}
      </header>
      {data.omittedChapterNumbers.length ? <p className="rd-omitted" role="status" aria-label={`Omitted unapproved chapters: ${data.omittedChapterNumbers.join(", ")}`}><span className="studio-pill" data-tone="pending"><span aria-hidden="true">●</span><span>Omitted unapproved chapters: {data.omittedChapterNumbers.join(", ")}</span></span></p> : null}
      {data.chapters.length ? (
        <div className="rd-continuous">
          {data.chapters.map((chapter) => (
            <article className="rd-chapter" id={`chapter-${chapter.chapter_number}`} key={chapter.id}>
              <h2>{chapter.title}</h2>
              <p className="rd-jump"><a href={`/chapter-desk?projectId=${props.projectId}&chapterId=${chapter.id}`}>Jump to edit</a></p>
              <p>{chapter.prose}</p>
            </article>
          ))}
        </div>
      ) : <p className="studio-empty"><strong>Nothing approved yet</strong>Approve a chapter on the Desk, then return here to read committed prose. {props.projectId ? <a href={`/chapter-desk?projectId=${props.projectId}`}>Open Chapter Desk</a> : null}</p>}
    </div>
  );
}
