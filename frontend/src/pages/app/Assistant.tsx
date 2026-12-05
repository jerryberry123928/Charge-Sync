import { useState } from 'react';
import { motion } from 'framer-motion';
import { AlertTriangle, Bot, Cpu, Send, ShieldCheck, Sparkles, Wrench } from 'lucide-react';
import { api } from '../../lib/endpoints';
import { useAuth } from '../../context/AuthContext';
import { useResource } from '../../hooks/useResource';
import type { AssistantResponse } from '../../lib/types';

const SAMPLE_PROMPTS = [
  'Find an available 120 kW charger near Electronic City',
  'Which station has the lowest tariff?',
  'Show my previous charging sessions',
  'How much did I spend on charging this month?',
  'Are there any chargers reporting overheating?',
  'Explain why charger number 4 was flagged',
];

/** Clean, safe lightweight markdown renderer for Gemini structured responses. */
function FormattedAnswer({ text }: { text: string }) {
  const lines = text.split('\n');
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: '0.92rem', lineHeight: 1.6, color: 'var(--ink-2)' }}>
      {lines.map((raw, i) => {
        const line = raw.trim();
        if (!line) return <div key={i} style={{ height: 4 }} />;
        if (line === '---') return <hr key={i} style={{ border: 'none', borderTop: '1px solid var(--hairline)', margin: '6px 0' }} />;
        if (line.startsWith('### ')) {
          return (
            <h4 key={i} style={{ fontSize: '0.98rem', color: 'var(--ink)', marginTop: 6 }}>
              {renderInline(line.slice(4))}
            </h4>
          );
        }
        if (line.startsWith('* ') || line.startsWith('- ')) {
          return (
            <div key={i} style={{ display: 'flex', gap: 8, paddingLeft: 6 }}>
              <span style={{ color: 'var(--cyan)' }}>•</span>
              <span>{renderInline(line.slice(2))}</span>
            </div>
          );
        }
        return <p key={i}>{renderInline(line)}</p>;
      })}
    </div>
  );
}

function renderInline(str: string) {
  const parts = str.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return <strong key={idx} style={{ color: 'var(--ink)', fontWeight: 600 }}>{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith('`') && part.endsWith('`')) {
      return (
        <code key={idx} style={{ padding: '1px 5px', borderRadius: 4, background: 'var(--bg-3)', color: 'var(--cyan)', fontSize: '0.84em' }}>
          {part.slice(1, -1)}
        </code>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

export function Assistant() {
  const { isOperator } = useAuth();
  const llmStatus = useResource(() => api.assistantStatus(), []);
  const [question, setQuestion] = useState('');
  const [history, setHistory] = useState<AssistantResponse[]>([]);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const send = async (qText?: string) => {
    const q = (qText ?? question).trim();
    if (!q) return;
    setLoading(true);
    setErr(null);
    try {
      const chatHist = history
        .slice(0, 4)
        .reverse()
        .flatMap((h) => [
          { role: 'user', content: h.question },
          { role: 'assistant', content: h.answer },
        ]);
      const res = await api.assistant(q, chatHist);
      setHistory((prev) => [res, ...prev]);
      if (!qText) setQuestion('');
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'Failed to query LLM assistant');
    } finally {
      setLoading(false);
    }
  };

  const configured = llmStatus.data?.configured ?? false;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18, maxWidth: 980, margin: '0 auto' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <span className="cs-badge cs-badge--cyan"><Cpu size={12} /> GEMINI TOOL-CALLING ASSISTANT</span>
          <h1 style={{ marginTop: 8, fontSize: '1.6rem' }}>ChargeSync AI Assistant</h1>
          <p className="muted" style={{ marginTop: 4, fontSize: '0.9rem' }}>
            Live LLM reasoning over 7 controlled read-only PostgreSQL tools scoped strictly to your{' '}
            <strong className="mono">{isOperator ? 'OPERATOR' : 'EV_USER'}</strong> role.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <span className={`cs-badge ${configured ? 'cs-badge--lime' : 'cs-badge--amber'}`}>
            {configured ? `${llmStatus.data?.provider?.toUpperCase()} · ${llmStatus.data?.model}` : 'LLM NOT CONFIGURED'}
          </span>
          <span className="cs-badge cs-badge--cyan">
            <ShieldCheck size={12} /> RBAC ENFORCED
          </span>
        </div>
      </div>

      {!llmStatus.loading && !configured && (
        <div className="panel" style={{ padding: 16, borderColor: 'var(--amber)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--amber)', fontWeight: 600, marginBottom: 6 }}>
            <AlertTriangle size={16} /> LLM Provider Not Configured (No Fake Keyword Fallback)
          </div>
          <p className="muted" style={{ fontSize: '0.85rem' }}>
            Set <code>LLM_PROVIDER</code> and <code>GEMINI_API_KEY</code> / <code>OPENAI_API_KEY</code> / <code>OLLAMA_BASE_URL</code> in <code>.env</code> and restart Uvicorn.
          </p>
        </div>
      )}

      {/* Suggested Questions */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        {SAMPLE_PROMPTS.map((p) => (
          <button
            key={p}
            type="button"
            className="btn btn--secondary btn--sm"
            style={{ fontSize: '0.79rem', padding: '6px 11px' }}
            disabled={loading}
            onClick={() => send(p)}
          >
            <Sparkles size={12} style={{ color: 'var(--cyan)' }} />
            {p}
          </button>
        ))}
      </div>

      {/* Prompt Composer */}
      <form
        className="panel"
        style={{ padding: 12, display: 'flex', gap: 10, alignItems: 'center' }}
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        <input
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Ask about tariffs, sessions, spending, overheating chargers, or demand forecasts…"
          style={{ flex: 1, padding: '10px 14px' }}
        />
        <button type="submit" className="btn btn--primary" disabled={loading || !question.trim()}>
          <Send size={14} /> {loading ? 'Thinking…' : 'Send'}
        </button>
      </form>

      {loading && (
        <div className="panel" style={{ padding: 16, display: 'flex', alignItems: 'center', gap: 12, borderColor: 'rgba(0,212,255,0.3)' }}>
          <span className="cs-live-dot" style={{ background: 'var(--cyan)', boxShadow: '0 0 10px var(--cyan)' }} />
          <span className="mono" style={{ fontSize: '0.82rem', color: 'var(--cyan)' }}>
            Executing authorized PostgreSQL tools & synthesizing response…
          </span>
        </div>
      )}

      {err && (
        <div className="panel" style={{ padding: 14, borderColor: 'var(--red)', color: 'var(--red)', fontSize: '0.86rem' }}>
          {err}
        </div>
      )}

      {history.length === 0 && !loading ? (
        <div className="panel" style={{ padding: 36, textAlign: 'center' }}>
          <Bot size={28} style={{ color: 'var(--cyan)', margin: '0 auto 10px' }} />
          <h3 style={{ fontSize: '1.05rem' }}>Ready for Live Infrastructure Queries</h3>
          <p className="muted" style={{ marginTop: 6, maxWidth: 520, marginInline: 'auto', fontSize: '0.86rem' }}>
            Ask any natural-language question above. Responses distinguish observed PostgreSQL facts from ML model predictions and list every database tool invoked.
          </p>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {history.map((item, idx) => (
            <motion.div
              key={`${item.question}-${idx}`}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.22 }}
              className="panel"
              style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 12 }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, paddingBottom: 10, borderBottom: '1px solid var(--hairline)' }}>
                <strong style={{ color: 'var(--ink)', fontSize: '0.94rem' }}>{item.question}</strong>
                <span className={`cs-badge ${item.data_type === 'FACT' ? 'cs-badge--lime' : item.data_type === 'PREDICTION' ? 'cs-badge--cyan' : 'cs-badge--amber'}`}>
                  {item.data_type}
                </span>
              </div>

              <FormattedAnswer text={item.answer} />

              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', paddingTop: 8, borderTop: '1px solid var(--hairline)' }}>
                <Wrench size={12} style={{ color: 'var(--steel)' }} />
                <span className="mono muted" style={{ fontSize: '0.71rem' }}>Tools:</span>
                {(item.sources ?? []).length > 0 ? (
                  (item.sources ?? []).map((src, si) => (
                    <span key={si} className="cs-kbd" style={{ fontSize: '0.68rem' }}>
                      {src}
                    </span>
                  ))
                ) : (
                  <span className="mono muted" style={{ fontSize: '0.71rem' }}>Direct synthesis</span>
                )}
              </div>
            </motion.div>
          ))}
        </div>
      )}
    </div>
  );
}
