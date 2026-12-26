import { ArrowUp } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import type { Brief } from "../api/types";
import { useApi } from "../api/useApi";
import { rankBriefs } from "../ask";
import { Loaded } from "../components/ui";
import { useWorkspace } from "../context";

interface Turn {
  id: number;
  question: string;
  brief: Brief | null;
}

// Kept for the visit, so the conversation survives moving between sections.
let saved: Turn[] = [];
let nextId = 1;

export function Ask({ focus }: { focus?: string }) {
  const state = useApi<Brief[]>("/api/briefs");
  return (
    <Loaded state={state} height={480}>
      {(briefs) => <Thread briefs={briefs} focus={focus} />}
    </Loaded>
  );
}

function start(briefs: Brief[], focus?: string): Turn[] {
  const wanted = briefs.find((brief) => brief.id === focus);
  if (wanted && saved.at(-1)?.brief?.id !== wanted.id) {
    saved = [...saved, { id: nextId++, question: wanted.question, brief: wanted }];
  } else if (saved.length === 0 && briefs[0]) {
    saved = [{ id: nextId++, question: briefs[0].question, brief: briefs[0] }];
  }
  return saved;
}

function Thread({ briefs, focus }: { briefs: Brief[]; focus?: string }) {
  const { go } = useWorkspace();
  const [turns, setTurns] = useState<Turn[]>(() => start(briefs, focus));
  const [text, setText] = useState("");
  const last = useRef<HTMLDivElement>(null);
  const asked = new Set(turns.map((turn) => turn.brief?.id));
  const suggestions = briefs.filter((brief) => brief.featured && !asked.has(brief.id));

  useEffect(() => {
    if (turns.length > 1) {
      last.current?.scrollIntoView({ block: "center" });
    }
  }, [turns.length]);

  const add = (question: string, brief: Brief | null) => {
    saved = [...saved, { id: nextId++, question, brief }];
    setTurns(saved);
    setText("");
  };

  return (
    <>
      <div className="thread" aria-live="polite">
        {turns.map((turn, index) => (
          <div
            key={turn.id}
            ref={index === turns.length - 1 ? last : undefined}
            className="flex flex-col gap-3"
          >
            <p className="bubble mine">{turn.question}</p>
            <div className="bubble theirs">
              {turn.brief ? (
                <>
                  <p className="text-lg font-semibold">{turn.brief.answer}</p>
                  <ul className="mt-3 grid list-disc gap-1.5 pl-5">
                    {turn.brief.points.map((point) => (
                      <li key={point}>{point}</li>
                    ))}
                  </ul>
                  <div className="mt-4 grid gap-1">
                    <span className="dim small">Based on</span>
                    {turn.brief.evidence.map((item) => (
                      <button
                        key={item.label}
                        type="button"
                        className="flex min-h-11 items-center justify-between gap-4 rounded-2xl bg-(--fill) px-4 text-[15px]"
                        onClick={() => go(item.section)}
                      >
                        <span>{item.label}</span>
                        <span className="num font-semibold">{item.value}</span>
                      </button>
                    ))}
                  </div>
                </>
              ) : (
                <p>
                  I can't answer that. I can cover stock, purchasing, forecasts, disruptions, and any
                  product, supplier or warehouse by name.
                </p>
              )}
            </div>
          </div>
        ))}
        {suggestions.length ? (
          <div className="flex flex-wrap gap-2" aria-label="Suggested questions" role="group">
            {suggestions.map((brief) => (
              <button
                key={brief.id}
                type="button"
                className="chip wrap"
                onClick={() => add(brief.question, brief)}
              >
                {brief.question}
              </button>
            ))}
          </div>
        ) : null}
        <p className="dim small px-1">
          Answers are written from engine results and matched to your question by keyword. No language
          model is used.
        </p>
      </div>
      <form
        className="composer"
        onSubmit={(event) => {
          event.preventDefault();
          const question = text.trim();
          if (question) {
            add(question, rankBriefs(question, briefs)[0] ?? null);
          }
        }}
      >
        <label className="field">
          <span className="sr-only">Ask a question</span>
          <input
            id="ask-input"
            autoComplete="off"
            placeholder="Ask about a product, supplier or plan"
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
          <button type="submit" className="send" aria-label="Ask" disabled={!text.trim()}>
            <ArrowUp size={20} strokeWidth={2.6} aria-hidden="true" />
          </button>
        </label>
      </form>
    </>
  );
}
