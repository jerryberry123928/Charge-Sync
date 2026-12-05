import { useMemo, useState, type FormEvent } from 'react';
import type { EChartsOption } from 'echarts';
import { Activity, Send } from 'lucide-react';
import { Badge, Button, EmptyState, ErrorState, FormError, LoadingBlock, PageHeader, Panel, SelectField, TextField } from '../../components/ui';
import { EChart } from '../../components/charts/EChart';
import { useLiveEvents } from '../../hooks/useLiveEvents';
import { useToast } from '../../context/ToastContext';
import { useResource } from '../../hooks/useResource';
import { api } from '../../lib/endpoints';
import { formatDateTime } from '../../lib/format';

interface Filters {
  charger_id: string;
  fault_code: string;
  min_temp: string;
  anomalies_only: boolean;
}

const EMPTY: Filters = { charger_id: '', fault_code: '', min_temp: '', anomalies_only: false };

export function Telemetry() {
  const toast = useToast();
  const [draft, setDraft] = useState<Filters>(EMPTY);
  const [applied, setApplied] = useState<Filters>(EMPTY);
  const chargers = useResource(() => api.chargers.list(), []);
  const records = useResource(
    () =>
      api.telemetry.list({
        charger_id: applied.charger_id ? Number(applied.charger_id) : undefined,
        fault_code: applied.fault_code.trim() || undefined,
        min_temp: applied.min_temp ? Number(applied.min_temp) : undefined,
        anomalies_only: applied.anomalies_only || undefined,
      }),
    [applied]
  );

  const [packet, setPacket] = useState({ charger_id: '', session_id: '', voltage: '400', current: '80', temp_c: '40', fault_codes: '' });
  const [ingestError, setIngestError] = useState<string | null>(null);
  const [ingesting, setIngesting] = useState(false);

  useLiveEvents((ev) => {
    if (ev.event === 'telemetry_tick' || ev.event === 'telemetry_alert') {
      records.reload();
    }
  });

  const telemetryChartOption = useMemo<EChartsOption>(() => {
    const ordered = [...(records.data ?? [])].slice(0, 20).reverse();
    return {
      grid: { top: 28, right: 50, bottom: 28, left: 48 },
      tooltip: { trigger: 'axis' },
      legend: { top: 0, textStyle: { color: '#94a3b8', fontSize: 11 } },
      xAxis: {
        type: 'category',
        data: ordered.map((t) => `#${t.charger_id} · ${new Date(t.recorded_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`),
        axisLine: { lineStyle: { color: 'rgba(255,255,255,0.12)' } },
        axisLabel: { color: '#7f8da3', fontSize: 10 },
      },
      yAxis: [
        {
          type: 'value',
          name: 'Temp (°C)',
          min: 0,
          max: (val: { max: number }) => Math.max(85, Math.ceil(val.max + 8)),
          nameTextStyle: { color: '#f59e0b', fontSize: 10 },
          splitLine: { lineStyle: { color: 'rgba(255,255,255,0.06)' } },
          axisLabel: { color: '#7f8da3', fontSize: 10 },
        },
        {
          type: 'value',
          name: 'Voltage (V)',
          nameTextStyle: { color: '#00d4ff', fontSize: 10 },
          splitLine: { show: false },
          axisLabel: { color: '#7f8da3', fontSize: 10 },
        },
      ],
      series: [
        {
          name: 'Temp (°C)',
          type: 'line',
          smooth: true,
          yAxisIndex: 0,
          lineStyle: { color: '#f59e0b', width: 2 },
          itemStyle: { color: '#f59e0b' },
          markLine: {
            silent: true,
            symbol: 'none',
            lineStyle: { color: '#f43f5e', type: 'dashed' },
            data: [{ yAxis: 75, name: '75°C Safety Limit' }],
          },
          data: ordered.map((t) => (t.temp_c !== null ? Number(t.temp_c) : null)),
        },
        {
          name: 'Voltage (V)',
          type: 'line',
          smooth: true,
          yAxisIndex: 1,
          lineStyle: { color: '#00d4ff', width: 2 },
          itemStyle: { color: '#00d4ff' },
          data: ordered.map((t) => (t.voltage !== null ? Number(t.voltage) : null)),
        },
      ],
    };
  }, [records.data]);

  const applyFilters = (e: FormEvent) => {
    e.preventDefault();
    setApplied({ ...draft });
  };

  const ingest = async (e: FormEvent) => {
    e.preventDefault();
    setIngesting(true);
    setIngestError(null);
    try {
      const faults = packet.fault_codes
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const row = await api.telemetry.ingest({
        charger_id: Number(packet.charger_id || chargers.data?.[0]?.charger_id),
        session_id: packet.session_id ? Number(packet.session_id) : null,
        sensor_payload_jsonb: { voltage: Number(packet.voltage), current: Number(packet.current), temp_c: Number(packet.temp_c), fault_codes: faults },
      });
      if (row.is_anomaly_flag) toast.info(`Reading saved and flagged as an anomaly for charger #${row.charger_id}.`);
      else toast.success(`Reading saved for charger #${row.charger_id}.`);
      setPacket((p) => ({ ...p, fault_codes: '' }));
      records.reload();
    } catch (err) {
      setIngestError((err as Error).message);
    } finally {
      setIngesting(false);
    }
  };

  const chargerOptions = (chargers.data ?? []).map((c) => (
    <option key={c.charger_id} value={c.charger_id}>
      #{c.charger_id} {c.hardware_model} · {c.station_name}
    </option>
  ));

  return (
    <>
      <PageHeader title="Telemetry" lead="Sensor readings sent by chargers: voltage, current, temperature and fault codes. Readings at 75 °C or above, or with any fault code, are flagged automatically." />

      {records.data && records.data.length > 0 && (
        <div style={{ marginBottom: 16 }}>
          <Panel title="Thermal & Electrical Telemetry Trend" subtitle="Real JSONB sensor readings (dashed line = 75 °C automatic rule alert threshold)">
            <EChart option={telemetryChartOption} height={220} ariaLabel="Telemetry voltage and temperature trend chart" />
          </Panel>
        </div>
      )}

      <div className="grid grid--main-side">
        <div>
          <form className="toolbar panel" onSubmit={applyFilters} style={{ padding: 18 }}>
            <SelectField label="Charger" value={draft.charger_id} onChange={(e) => setDraft({ ...draft, charger_id: e.target.value })}>
              <option value="">All chargers</option>
              {chargerOptions}
            </SelectField>
            <TextField label="Fault code" placeholder="ERR_OVERHEAT" value={draft.fault_code} onChange={(e) => setDraft({ ...draft, fault_code: e.target.value })} />
            <TextField label="Min. temperature (°C)" type="number" value={draft.min_temp} onChange={(e) => setDraft({ ...draft, min_temp: e.target.value })} />
            <label className="checkbox">
              <input type="checkbox" checked={draft.anomalies_only} onChange={(e) => setDraft({ ...draft, anomalies_only: e.target.checked })} />
              Flagged only
            </label>
            <Button type="submit">Apply filters</Button>
            <Button
              variant="ghost"
              onClick={() => {
                setDraft(EMPTY);
                setApplied(EMPTY);
              }}
            >
              Clear
            </Button>
          </form>

          <Panel flush className="mt" title="Readings" subtitle={records.data ? `Latest ${records.data.length} readings, newest first` : undefined}>
            {records.error && <ErrorState message={records.error} onRetry={records.reload} />}
            {!records.data && records.loading && (
              <div style={{ padding: 24 }}>
                <LoadingBlock rows={6} />
              </div>
            )}
            {records.data &&
              (records.data.length ? (
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Recorded</th>
                        <th>Charger</th>
                        <th className="right">Voltage</th>
                        <th className="right">Current</th>
                        <th className="right">Temp.</th>
                        <th>Faults</th>
                        <th>Raw payload</th>
                      </tr>
                    </thead>
                    <tbody>
                      {records.data.map((t) => (
                        <tr key={`${t.charger_id}-${t.recorded_at}`}>
                          <td>
                            <span className="cell-main">{formatDateTime(t.recorded_at)}</span>
                            {t.is_anomaly_flag ? <Badge tone="bad">Flagged</Badge> : <span className="cell-sub">Normal</span>}
                          </td>
                          <td>
                            <span className="cell-main">
                              #{t.charger_id} {t.hardware_model}
                            </span>
                            <span className="cell-sub">
                              {t.station_name}
                              {t.session_id ? ` · session #${t.session_id}` : ''}
                            </span>
                          </td>
                          <td className="right">{t.voltage ?? '—'} V</td>
                          <td className="right">{t.current_amp ?? '—'} A</td>
                          <td className="right">{t.temp_c ?? '—'} °C</td>
                          <td>{t.fault_codes?.length ? t.fault_codes.map((f) => <Badge key={f} tone="bad">{f}</Badge>) : <span className="muted">None</span>}</td>
                          <td>
                            <details className="payload">
                              <summary>View JSON</summary>
                              <pre className="json">{JSON.stringify(t.sensor_payload_jsonb, null, 2)}</pre>
                            </details>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <EmptyState icon={<Activity size={22} />} title="No readings match these filters" body="Clear the filters or lower the temperature threshold." />
              ))}
          </Panel>
        </div>

        <Panel title="Send a test reading" subtitle="Saves a sensor reading as if it came from the charger.">
          <form className="form-grid" onSubmit={ingest}>
            <SelectField label="Charger" value={packet.charger_id} onChange={(e) => setPacket({ ...packet, charger_id: e.target.value })} className="span-2">
              {chargerOptions}
            </SelectField>
            <TextField label="Voltage (V)" type="number" step="0.1" value={packet.voltage} onChange={(e) => setPacket({ ...packet, voltage: e.target.value })} required />
            <TextField label="Current (A)" type="number" step="0.1" value={packet.current} onChange={(e) => setPacket({ ...packet, current: e.target.value })} required />
            <TextField label="Temperature (°C)" type="number" step="0.1" value={packet.temp_c} onChange={(e) => setPacket({ ...packet, temp_c: e.target.value })} required />
            <TextField label="Session # (optional)" type="number" min={1} value={packet.session_id} onChange={(e) => setPacket({ ...packet, session_id: e.target.value })} />
            <TextField
              label="Fault codes"
              placeholder="ERR_OVERHEAT, ERR_GROUND"
              hint="Comma separated. Leave empty for a normal reading."
              value={packet.fault_codes}
              onChange={(e) => setPacket({ ...packet, fault_codes: e.target.value })}
              className="span-2"
            />
            <div className="span-2">
              <FormError message={ingestError} />
            </div>
            <Button type="submit" icon={<Send size={15} />} loading={ingesting} className="span-2">
              Save reading
            </Button>
          </form>
        </Panel>
      </div>
    </>
  );
}
