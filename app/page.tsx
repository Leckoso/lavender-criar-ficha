"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import catalogs from "@/data/catalogs.json";

const C: any = catalogs;
const ATTRS = [
  ["FOR", "Força", "Ataques pesados, empurrar, levantar, agarrar, carga."],
  ["AGI", "Agilidade", "Armas leves e à distância, Defesa, iniciativa, furtividade."],
  ["VIG", "Vigor", "Vida máxima, resistir a veneno, doença, frio e cansaço."],
  ["MEN", "Mente", "Conhecimento, investigar, decifrar, estratégia, alquimia."],
  ["PRE", "Presença", "Persuadir, intimidar, liderar, negociar, reputação."],
  ["ESP", "Espírito", "Mana e Aura, conjurar, resistir a magia e à Corrupção."],
] as const;
const TABS = ["Criar personagem", "Vocações", "Minha conta", "Minha ficha", "Enviar ao Mestre", "Regras", "Administrador"];
const capFor = (level: number) => (level <= 4 ? 3 : level <= 7 ? 4 : 5);
const clamp = (v: any, min: number, max: number) => { const n = Number(v); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : min; };
// Criação v2.1: distribuir +2/+1/+1/0/0/−1 (soma +3); 40+ anos soma +2. Depois, 1 ponto por nível.
// Entrada numérica: texto intermediário ("-", "-5", "") NÃO vira valor.
// Sem isso, digitar "-" caía no mínimo (0 ou 1) e o dígito seguinte colava
// nele: pacto -5 virava 5, quantidade -3 virava 13. Retorna null para
// rejeitar a entrada e manter o valor válido anterior.
function parseNumInput(raw: string, min: number): number | null {
  const t = String(raw).trim();
  if (t === "" || t === "-" || t === "+") return null;
  const n = Number(t.replace(",", "."));
  if (!Number.isFinite(n) || n < min) return null;
  return n;
}
const attrBudget = (sh: any) => (Number(sh.age) >= 40 ? 2 : 3) + (clamp(sh.level, 1, 10) - 1);
const attrUsed = (sh: any) => ATTRS.reduce((t, [k]: any) => t + (sh.attrs?.[k] || 0), 0);
const attrFloor = (sh: any) => (Number(sh.age) >= 40 ? -2 : -1);
const skillAllowance = (sh: any) => { const a = Number(sh.age) || 20; return (a < 15 ? 2 : a <= 25 ? 3 : a <= 39 ? 4 : 5) + (/humano/i.test(sh.race || "") ? 1 : 0); };
function sanitize(sh: any) {
  const out = { ...defaultSheet(), ...sh, attrs: { ...defaultSheet().attrs, ...(sh?.attrs || {}) } };
  out.level = clamp(out.level, 1, 10); out.pactLevel = clamp(out.pactLevel, 0, 10);
  out.age = out.age === "" || out.age == null ? "" : String(clamp(out.age, 1, 999));
  out.corrupcao = clamp(out.corrupcao, 0, 99); out.silver = clamp(out.silver, 0, 999999); out.gold = clamp(out.gold, 0, 999999);
  out.bonusVida = clamp(out.bonusVida, -99, 999); out.bonusMana = clamp(out.bonusMana, -99, 999);
  const d = derived(out);
  out.fadiga = clamp(out.fadiga, 0, Math.max(d.fadigaMax, 0));
  if (out.vidaAtual != null) out.vidaAtual = clamp(out.vidaAtual, 0, Math.max(d.vida, 0));
  if (out.manaAtual != null) out.manaAtual = clamp(out.manaAtual, 0, Math.max(d.mana, 0));
  out.inventory = (out.inventory || []).map((i: any) => ({ ...i, qty: clamp(i.qty, 1, 9999), weight: clamp(i.weight, 0, 9999) }));
  ATTRS.forEach(([k]: any) => { out.attrs[k] = clamp(out.attrs[k], attrFloor(out), capFor(out.level)); });
  return out;
}

const defaultSheet = () => ({
  name: "", player: "", age: "", race: C.races[0]?.name || "Humano", faction: "",
  continent: "Lavender — Cidadela dos Começos", className: C.classes[0]?.name || "Lâmina Errante",
  level: 1, concept: "", attrs: { FOR: 2, AGI: 1, VIG: 1, MEN: 0, PRE: 0, ESP: -1 },
  skills: [] as string[], vocations: [] as any[], pactGuardian: C.pactGuardians[0]?.name || "Aurelion",
  pactLevel: 1, story: "", inventory: [] as any[], silver: 60, gold: 0,
  abilities: [] as any[], vidaAtual: null as any, manaAtual: null as any,
  corrupcao: 0, fadiga: 0, bonusVida: 0, bonusMana: 0,
});

async function rpc(action: string, payload: any = {}) {
  const r = await fetch("/api/rpc", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, ...payload }) });
  const data = await r.json();
  if (!data.ok) throw new Error(data.error || "Erro.");
  return data;
}

function derived(s: any) {
  const cls = C.classes.find((c: any) => c.name === s.className) || {};
  const vida = 15 + s.attrs.VIG * 2 + (s.level - 1) * 3 + (cls.vidaBonus || 0) + (s.bonusVida || 0);
  const mana = 20 + s.attrs.ESP * 4 + (s.level - 1) * 5 + (s.pactLevel - 1) * 15 + (cls.manaBonus || 0) + (s.bonusMana || 0);
  const defesa = 10 + s.attrs.AGI;
  const cargaMax = 10 + s.attrs.FOR * 2;
  const carga = s.inventory.reduce((t: number, i: any) => t + (i.weight || 0) * (i.qty || 1), 0);
  const preparadas = 3 + Math.floor(Math.max(s.attrs.ESP, 0) / 2) + Math.floor(Math.max(s.attrs.MEN, 0) / 2);
  const fadigaMax = 3 + s.attrs.VIG;
  return { vida, mana, defesa, carga, cargaMax, preparadas, fadigaMax, cls };
}

function diff(official: any, pending: any, path = ""): string[] {
  if (!official) return ["Ficha nova (primeiro envio)"];
  const out: string[] = [];
  const keys = new Set([...Object.keys(official || {}), ...Object.keys(pending || {})]);
  keys.forEach((k) => {
    const a = official?.[k], b = pending?.[k];
    if (JSON.stringify(a) === JSON.stringify(b)) return;
    if (a && b && typeof a === "object" && typeof b === "object" && !Array.isArray(a)) out.push(...diff(a, b, path + k + "."));
    else out.push(`${path}${k}: ${JSON.stringify(a) ?? "—"} → ${JSON.stringify(b) ?? "—"}`);
  });
  return out.slice(0, 60);
}

// Campo numérico com texto próprio enquanto focado: o que a pessoa digita
// (inclusive "-5") fica na tela sem ser convertido; só número válido dentro
// do mínimo entra na ficha. Ao sair do campo, volta a mostrar o valor válido.
function NumInput({ value, min = 0, max, onChange }: any) {
  const [text, setText] = useState(String(value ?? ""));
  const [focused, setFocused] = useState(false);
  useEffect(() => { if (!focused) setText(String(value ?? "")); }, [value, focused]);
  // type="text" + inputMode: em type="number" o navegador esconde o "-"
  // intermediário e o sinal se perderia antes do dígito seguinte.
  return (
    <input
      type="text"
      inputMode={min < 0 ? "text" : "decimal"}
      value={text}
      onFocus={() => setFocused(true)}
      onBlur={() => { setFocused(false); setText(String(value ?? "")); }}
      onChange={(e) => {
        const raw = e.target.value;
        if (!/^-?\d*([.,]\d*)?$/.test(raw)) return; // só dígitos, sinal e decimal
        setText(raw);
        const n = parseNumInput(raw, min);
        if (n === null) return; // entrada negativa/incompleta: mantém o valor válido anterior
        if (max != null && n > max) { onChange(max); setText(String(max)); return; }
        onChange(n);
      }}
    />
  );
}

export default function Home() {
  const [tab, setTab] = useState(TABS[0]);
  const [step, setStep] = useState(1);
  const [sheet, setSheet] = useState<any>(defaultSheet());
  const [account, setAccount] = useState<any>(null);
  const [sheetRow, setSheetRow] = useState<any>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  // null = ainda não sabemos (não mostrar nem primeiro acesso nem login)
  const [adminConfigured, setAdminConfigured] = useState<boolean | null>(null);
  const [connError, setConnError] = useState("");
  const [msg, setMsg] = useState("");
  const [online, setOnline] = useState<any[]>([]);
  const [liveAt, setLiveAt] = useState<number>(0);
  const [adminData, setAdminData] = useState<any>(null);
  const [search, setSearch] = useState("");
  const [abilitySearch, setAbilitySearch] = useState("");
  const [roll, setRoll] = useState("");
  const [form, setForm] = useState<any>({});
  const saveTimer = useRef<any>(null);
  const d = derived(sheet);

  const flash = (m: string) => { setMsg(m); setTimeout(() => setMsg(""), 6000); };

  async function refresh() {
    try {
      const me = await rpc("me");
      setAccount(me.account); setIsAdmin(!!me.isAdmin); setAdminConfigured(!!me.adminConfigured);
      setLiveAt(Date.now()); setConnError("");
      if (me.sheet) { setSheetRow(me.sheet); }
      if (me.isAdmin) setAdminData(await rpc("adminData")); else setAdminData(null);
      return me;
    } catch (e: any) {
      setConnError(e.message || "Falha ao falar com o servidor.");
      return null;
    }
  }
  const [draftRestored, setDraftRestored] = useState(false);
  useEffect(() => {
    try {
      const raw = localStorage.getItem("lavender-rascunho-v1");
      if (raw) { const saved = JSON.parse(raw); if (saved?.sheet) { setSheet(sanitize(saved.sheet)); if (saved.step) setStep(clamp(saved.step, 1, 8)); setDraftRestored(true); } }
    } catch {}
    refresh();
  }, []);
  useEffect(() => {
    try { localStorage.setItem("lavender-rascunho-v1", JSON.stringify({ sheet, step })); } catch {}
  }, [sheet, step]);
  // Tempo real: pulso curto (2s) + indicador. O servidor confirma estado/presença.
  useEffect(() => {
    let alive = true;
    const tick = async () => {
      try {
        const p = await rpc("pulse");
        if (!alive) return;
        setOnline(p.online); setLiveAt(Date.now()); setConnError("");
        if (typeof p.adminConfigured === "boolean") setAdminConfigured(p.adminConfigured);
        if (typeof p.isAdmin === "boolean" && p.isAdmin !== isAdmin) { refresh(); return; }
        if (sheetRow && p.sheetVersion && p.sheetVersion !== sheetRow.version) refresh();
        if (isAdmin && adminData && p.pendingCount !== adminData.sheets.filter((s: any) => s.status === "aguardando_aceite").length) refresh();
      } catch (e: any) {
        if (alive) setConnError(e.message || "Falha ao falar com o servidor.");
      }
    };
    tick();
    const id = setInterval(tick, 2000);
    return () => { alive = false; clearInterval(id); };
  }, [sheetRow, isAdmin, adminData]);

  function update(patch: any, autosave = true) {
    const next = sanitize({ ...sheet, ...patch });
    setSheet(next);
    if (autosave && account) {
      clearTimeout(saveTimer.current);
      saveTimer.current = setTimeout(async () => {
        try {
          const r = await rpc("saveSheet", { sheet: next, baseVersion: sheetRow?.version });
          setSheetRow(r.sheet);
          flash(r.sheet.status === "aguardando_aceite" ? "Alteração salva e aguardando aceite do Mestre." : "Rascunho salvo.");
        } catch (e: any) { flash(e.message); }
      }, 800);
    }
  }

  function rollTest(attr: string) {
    const a = 1 + Math.floor(Math.random() * 10), b = 1 + Math.floor(Math.random() * 10);
    const total = a + b + sheet.attrs[attr];
    const label = a === 10 && b === 10 ? "Sucesso crítico!" : a === 1 && b === 1 ? "Falha crítica!" :
      total >= 15 ? "Sucesso completo" : total >= 10 ? "Sucesso com custo" : "Falha com complicação";
    setRoll(`${attr}: 2d10 (${a}+${b}) ${sheet.attrs[attr] >= 0 ? "+" : ""}${sheet.attrs[attr]} = ${total} — ${label}`);
  }

  const vocationsFiltered = C.vocations.filter((v: any) => (v.name + v.category + v.description).toLowerCase().includes(search.toLowerCase()));
  const abilitiesFound = useMemo(() => {
    const q = abilitySearch.toLowerCase();
    if (q.length < 2) return [];
    return [
      ...C.spells.filter((s: any) => s.name.toLowerCase().includes(q)).slice(0, 12).map((s: any) => ({ ...s, kind: "Magia" })),
      ...C.techniques.filter((s: any) => s.name.toLowerCase().includes(q)).slice(0, 12).map((s: any) => ({ ...s, kind: "Técnica" })),
    ];
  }, [abilitySearch]);

  const fullCode = "LAVENDER1:" + (typeof window !== "undefined" ? btoa(unescape(encodeURIComponent(JSON.stringify(sheet)))) : "");
  const summary = `${sheet.name || "Personagem sem nome"} · ${sheet.race} · ${sheet.className} · Nível ${sheet.level} · Vida ${d.vida} · Mana ${d.mana} · Defesa ${d.defesa}`;

  return (
    <div>
      <header><div className="wrap">
        <div className="logo">LAVENDER</div>
        <div className="sub">CINCO PORTÕES, UM PACTO</div>
        <div><span className="seal">✦ Lançamento oficial · 08/01/2027</span></div>
        <div className="muted" style={{ marginTop: 8 }}>
          <span style={{ color: connError ? "#ff8f8f" : liveAt && Date.now() - liveAt < 6000 ? "#8fe3a8" : "#f2cf5a" }}>●</span>{" "}
          {connError ? `Sem conexão com o servidor — ${connError} (tentando de novo…)`
            : liveAt ? "Ao vivo · verificado agora mesmo" : "Conectando…"}
          {online.length > 0 && ` · ${online.map((o: any) => o.label).join(", ")} online agora`}
        </div>
        <nav className="tabs">
          {TABS.map((t) => (
            <button key={t} className={tab === t ? "on" : ""} onClick={() => { setTab(t); setRoll(""); setSearch(""); if (t === "Administrador") refresh(); }}>
              {t === "Administrador" ? "★ Administrador" : t}
              {t === "Administrador" && adminData?.sheets?.some((s: any) => s.status === "aguardando_aceite") &&
                ` (${adminData.sheets.filter((s: any) => s.status === "aguardando_aceite").length})`}
            </button>
          ))}
        </nav>
        {msg && <div className="badge">{msg}</div>}
      </div></header>

      <main className="wrap">
        {tab === "Criar personagem" && (
          <section>
            <h1>CRIE SEU PERSONAGEM E ATRAVESSE <span className="gold">O PORTÃO</span></h1>
            <p className="muted">Monte a ficha do seu herói de Lavender aqui, no celular ou no PC. Você pode montar o rascunho livremente — para enviar a ficha ao Mestre, sua conta precisa estar liberada pelo administrador. Dinheiro inicial de exploração: <b>60 prata, igual para todos</b>, sem bônus de linhagem. <span className="badge">Rascunho salvo automaticamente neste aparelho</span>{draftRestored && " — restauramos o rascunho que você tinha começado."}</p>
            <div className="grid">
              <div className="card"><h3>1 · Crie sua conta</h3><p className="muted">Nome, usuário e senha. Pessoas seletas liberam na hora com o código universal.</p></div>
              <div className="card"><h3>2 · Monte o personagem</h3><p className="muted">Raça, classe, vocação, atributos, perícias, pacto e história. Vida/Mana calculados sozinhos.</p></div>
              <div className="card"><h3>3 · Envie ao Mestre</h3><p className="muted">Com a conta liberada, gere o código curto da ficha e mande no WhatsApp. Ele dá o Aceite.</p></div>
            </div>
            <div className="card">
              <div className="muted">PASSO {step} DE 8</div>
              {step === 1 && <><h2>Quem atravessa o portão?</h2><div className="grid">
                <div><label>Nome do personagem</label><input value={sheet.name} onChange={(e) => update({ name: e.target.value })} /></div>
                <div><label>Jogador/a</label><input value={sheet.player} onChange={(e) => update({ player: e.target.value })} /></div>
                <div><label>Idade</label><NumInput min={1} max={999} value={sheet.age} onChange={(n: number) => update({ age: String(n) })} /></div>
                <div><label>Conceito</label><input value={sheet.concept} onChange={(e) => update({ concept: e.target.value })} /></div></div></>}
              {step === 2 && <><h2>Raça e origem</h2><div className="grid">
                <div><label>Raça/Povo</label><select value={sheet.race} onChange={(e) => update({ race: e.target.value })}>{C.races.map((r: any) => <option key={r.name}>{r.name}</option>)}</select>
                <p className="muted">{C.races.find((r: any) => r.name === sheet.race)?.description}</p></div>
                <div><label>Continente de origem</label><select value={sheet.continent} onChange={(e) => update({ continent: e.target.value })}>
                  {["Lavender — Cidadela dos Começos", "Baberyon", "Glacital", "Ucrias", "Pompex"].map((c) => <option key={c}>{c}</option>)}</select></div>
                <div><label>Facção</label><input value={sheet.faction} onChange={(e) => update({ faction: e.target.value })} /></div></div></>}
              {step === 3 && <><h2>Classe</h2><label>Classe (30 classes)</label>
                <select value={sheet.className} onChange={(e) => update({ className: e.target.value })}>{C.classes.map((c: any) => <option key={c.name}>{c.name}</option>)}</select>
                <p className="muted">{d.cls.description}<br /><b>Especial:</b> {d.cls.special} (1× por descanso curto)</p></>}
              {step === 4 && <><h2>Atributos</h2><p className="muted">Criação: distribua +2, +1, +1, 0, 0, −1 (soma {attrBudget(sheet)} no nível {sheet.level}; 1 ponto por nível depois). Pontos usados: <b>{attrUsed(sheet)}/{attrBudget(sheet)}</b> · disponíveis: <b>{Math.max(attrBudget(sheet) - attrUsed(sheet), 0)}</b>. Teto atual: +{capFor(sheet.level)}, piso {attrFloor(sheet)}.</p>
                {attrUsed(sheet) > attrBudget(sheet) && <p className="badge">⚠ Acima do orçamento de pontos — tire {attrUsed(sheet) - attrBudget(sheet)} ponto(s).</p>}
                <AttrEditor sheet={sheet} update={update} rollTest={rollTest} enforceBudget /></>}
              {step === 5 && <><h2>Perícias</h2><SkillPicker sheet={sheet} update={update} /></>}
              {step === 6 && <><h2>Vocações</h2><VocationPicker sheet={sheet} update={update} search={search} setSearch={setSearch} list={vocationsFiltered} /></>}
              {step === 7 && <><h2>Pacto</h2><div className="grid">
                <div><label>Guardião do pacto</label><select value={sheet.pactGuardian} onChange={(e) => update({ pactGuardian: e.target.value })}>{C.pactGuardians.map((g: any) => <option key={g.name}>{g.name}</option>)}</select>
                <p className="muted">{C.pactGuardians.find((g: any) => g.name === sheet.pactGuardian)?.description}</p></div>
                <div><label>Nível do pacto</label><NumInput min={0} max={10} value={sheet.pactLevel} onChange={(n: number) => update({ pactLevel: n })} /></div></div></>}
              {step === 8 && <><h2>História e resumo</h2>
                <label>História</label><textarea rows={6} value={sheet.story} onChange={(e) => update({ story: e.target.value })} />
                <p className="muted">{summary}<br />Perícias: {sheet.skills.join(", ") || "nenhuma"} · Vocações: {sheet.vocations.map((v: any) => `${v.name} (${v.grade})`).join(", ") || "nenhuma"} · Pacto: {sheet.pactGuardian}, nível {sheet.pactLevel} · Carteira inicial: 60 prata.</p></>}
              <div style={{ display: "flex", gap: 8, marginTop: 16 }}>
                <button disabled={step === 1} onClick={() => { setStep(step - 1); setRoll(""); }}>← Voltar</button>
                {step < 8 ? <button className="gold" onClick={() => {
                  if (step === 1 && !sheet.name.trim()) { flash("Dê um nome ao personagem para continuar."); return; }
                  if (step === 1 && sheet.age && (Number(sheet.age) < 1 || Number(sheet.age) > 999)) { flash("Idade precisa ser um número plausível."); return; }
                  setStep(step + 1); setRoll("");
                }}>Continuar →</button>
                  : <button className="gold" onClick={() => setTab("Minha ficha")}>Ver minha ficha →</button>}
              </div>
              {roll && <p className="badge" style={{ marginTop: 12 }}>{roll}</p>}
            </div>
          </section>
        )}

        {tab === "Vocações" && (
          <section><h1>VOCAÇÕES — A PROFISSÃO FORA DO COMBATE</h1>
            <p className="muted">Vocação é livre, independente de raça e classe: nenhuma, uma ou várias, com graus Aprendiz, Praticante e Mestre.</p>
            <VocationPicker sheet={sheet} update={update} search={search} setSearch={setSearch} list={vocationsFiltered} />
          </section>
        )}

        {tab === "Minha conta" && (
          <section><h1>MINHA CONTA</h1>
            {!account ? (
              <div className="grid">
                <div className="card"><h3>Criar conta</h3>
                  <label>Seu nome</label><input onChange={(e) => setForm({ ...form, name: e.target.value })} />
                  <label>Usuário</label><input onChange={(e) => setForm({ ...form, username: e.target.value })} />
                  <label>Senha (mínimo 6 caracteres)</label><input type="password" onChange={(e) => setForm({ ...form, password: e.target.value })} />
                  <button className="gold" style={{ marginTop: 12 }} onClick={async () => {
                    if (!form.name?.trim() || !form.username?.trim()) { flash("Preencha seu nome e um usuário."); return; }
                    if ((form.password || "").length < 6) { flash("A senha precisa ter pelo menos 6 caracteres."); return; }
                    try { const r = await rpc("register", form); setAccount(r.account); flash("Conta criada. Use o código de liberação ou aguarde o administrador."); }
                    catch (e: any) { flash(e.message); }
                  }}>Criar conta e gerar pedido</button></div>
                <div className="card"><h3>Já tenho conta</h3>
                  <label>Usuário</label><input onChange={(e) => setForm({ ...form, username: e.target.value })} />
                  <label>Senha</label><input type="password" onChange={(e) => setForm({ ...form, password: e.target.value })} />
                  <button className="gold" style={{ marginTop: 12 }} onClick={async () => {
                    try { const r = await rpc("login", form); setAccount(r.account); if (r.sheet) { setSheetRow(r.sheet); setSheet(sanitize(r.sheet.pending || r.sheet.official || sheet)); } flash("Bem-vindo de volta!"); }
                    catch (e: any) { flash(e.message); }
                  }}>Entrar</button></div>
              </div>
            ) : (
              <div className="card">
                <p><b>{account.name}</b> (@{account.username}) — {account.approved ? <span className="badge">Conta liberada</span> : <span className="badge">Aguardando liberação</span>}</p>
                {!account.approved && <>
                  <label>Código de liberação</label>
                  <input placeholder="LAVENDER-XXXXXX" onChange={(e) => setForm({ ...form, code: e.target.value })} />
                  <button className="gold" style={{ marginTop: 12 }} onClick={async () => {
                    try { const r = await rpc("unlock", { code: form.code }); setAccount(r.account); flash("Conta liberada! Já pode enviar a ficha ao Mestre."); }
                    catch (e: any) { flash(e.message); }
                  }}>Liberar minha conta</button>
                  <p className="muted">Sem código? Seu pedido já está na área do administrador. Enquanto isso, monte o rascunho livremente.</p>
                </>}
                <button onClick={async () => { await rpc("logout"); setAccount(null); setIsAdmin(false); setAdminData(null); }}>Sair</button>
              </div>
            )}
          </section>
        )}

        {tab === "Minha ficha" && (
          <section>
            <h1>{sheet.name || "Personagem sem nome"}</h1>
            <p className="muted">{sheet.race} · {sheet.className} · Nível {sheet.level} · {sheet.continent}
              {sheetRow && <> · <span className="badge">{sheetRow.status === "aguardando_aceite" ? "Alterações aguardando aceite do Mestre" : sheetRow.status === "aceita" ? "Ficha aceita" : sheetRow.status}</span></>}</p>
            <div className="grid">
              {[["Vida máxima", d.vida], ["Mana máxima", d.mana], ["Defesa (10+AGI)", d.defesa], ["Carga", `${d.carga}/${d.cargaMax}`]].map(([k, v]: any) => (
                <div className="card" key={k}><label style={{ textAlign: "center" }}>{k}</label><div className="stat">{v}</div></div>
              ))}
            </div>
            <div className="card"><div className="grid">
              <div><label>Vida atual</label><NumInput min={0} max={d.vida} value={sheet.vidaAtual ?? d.vida} onChange={(n: number) => update({ vidaAtual: n })} /></div>
              <div><label>Mana atual</label><NumInput min={0} max={d.mana} value={sheet.manaAtual ?? d.mana} onChange={(n: number) => update({ manaAtual: n })} /></div>
              <div><label>Corrupção</label><NumInput min={0} max={99} value={sheet.corrupcao} onChange={(n: number) => update({ corrupcao: n })} /></div>
              <div><label>Fadiga (máx. {d.fadigaMax})</label><NumInput min={0} max={d.fadigaMax} value={sheet.fadiga} onChange={(n: number) => update({ fadiga: n })} /></div>
            </div>
            {d.carga > d.cargaMax && <p className="badge">⚠ Sobrecarga: carga {d.carga} acima do limite {d.cargaMax} — alivie a mochila.</p>}
            <p className="muted">Magias preparadas: {d.preparadas}/dia · Especial da classe: 1× por descanso curto · Toque em 2d10 num atributo para rolar o teste.</p>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button onClick={() => update({ manaAtual: Math.min(d.mana, (sheet.manaAtual ?? d.mana) + Math.ceil(d.mana / 2)), fadiga: Math.floor((sheet.fadiga || 0) / 2) })}>Descanso curto (+½ Mana, apaga metade da Fadiga)</button>
              <button onClick={() => update({ vidaAtual: d.vida, manaAtual: d.mana, fadiga: 0 })}>Descanso longo (Vida e Mana cheias)</button>
              <button className="gold" onClick={() => setTab("Enviar ao Mestre")}>Enviar para o Mestre →</button>
            </div>
            {roll && <p className="badge" style={{ marginTop: 12 }}>{roll}</p>}</div>

            <div className="card"><h2>Identidade</h2><div className="grid">
              <div><label>Nome</label><input value={sheet.name} onChange={(e) => update({ name: e.target.value })} /></div>
              <div><label>Jogador/a</label><input value={sheet.player} onChange={(e) => update({ player: e.target.value })} /></div>
              <div><label>Nível</label><NumInput min={1} max={10} value={sheet.level} onChange={(n: number) => update({ level: n })} /></div>
              <div><label>Raça/Povo</label><select value={sheet.race} onChange={(e) => update({ race: e.target.value })}>{C.races.map((r: any) => <option key={r.name}>{r.name}</option>)}</select></div>
              <div><label>Classe</label><select value={sheet.className} onChange={(e) => update({ className: e.target.value })}>{C.classes.map((c: any) => <option key={c.name}>{c.name}</option>)}</select></div>
              <div><label>Conceito</label><input value={sheet.concept} onChange={(e) => update({ concept: e.target.value })} /></div>
              <div><label>Idade</label><NumInput min={1} max={999} value={sheet.age} onChange={(n: number) => update({ age: String(n) })} /></div>
              <div><label>Continente de origem</label><select value={sheet.continent} onChange={(e) => update({ continent: e.target.value })}>{["Lavender — Cidadela dos Começos", "Baberyon", "Glacital", "Ucrias", "Pompex"].map((c) => <option key={c}>{c}</option>)}</select></div>
              <div><label>Facção</label><input value={sheet.faction} onChange={(e) => update({ faction: e.target.value })} /></div>
            </div></div>

            <div className="card"><h2>Atributos</h2>
              <p className="muted">1 ponto por nível (v2.1), teto +{capFor(sheet.level)} no nível {sheet.level}. Pontos usados: <b>{attrUsed(sheet)}/{attrBudget(sheet)}</b>. Subir Vigor/Espírito recalcula Vida/Mana na hora.</p>
              {attrUsed(sheet) > attrBudget(sheet) && <p className="badge">⚠ Atributos acima do orçamento ({attrUsed(sheet)}/{attrBudget(sheet)}) — o Mestre pode ajustar, mas o Aceite pode pedir correção.</p>}
              <AttrEditor sheet={sheet} update={update} rollTest={rollTest} />
              <div className="grid" style={{ marginTop: 12 }}>
                <div><label>Bônus de Vida máxima</label><NumInput min={-99} max={999} value={sheet.bonusVida} onChange={(n: number) => update({ bonusVida: n })} /></div>
                <div><label>Bônus de Mana máxima</label><NumInput min={-99} max={999} value={sheet.bonusMana} onChange={(n: number) => update({ bonusMana: n })} /></div>
              </div></div>

            <div className="card"><h2>Perícias</h2><SkillPicker sheet={sheet} update={update} /></div>
            <div className="card"><h2>Vocações</h2>
              <VocationPicker sheet={sheet} update={update} search={search} setSearch={setSearch} list={vocationsFiltered} /></div>

            <div className="card"><h2>Inventário e carteira</h2>
              <div className="grid">
                <div><label>Prata</label><NumInput min={0} max={999999} value={sheet.silver} onChange={(n: number) => update({ silver: n })} /></div>
                <div><label>Ouro (10 prata = 1 ouro)</label><NumInput min={0} max={999999} value={sheet.gold} onChange={(n: number) => update({ gold: n })} /></div>
              </div>
              <p className="muted">Dinheiro inicial de exploração: 60 prata — igual para todos.</p>
              <table><thead><tr><th>Item</th><th>Qtd.</th><th>Peso</th><th>Equipado</th><th></th></tr></thead>
              <tbody>{sheet.inventory.map((it: any, i: number) => (
                <tr key={i}>
                  <td><input value={it.name} onChange={(e) => { const inv = [...sheet.inventory]; inv[i] = { ...it, name: e.target.value }; update({ inventory: inv }); }} /></td>
                  <td><NumInput min={1} max={9999} value={it.qty} onChange={(n: number) => { const inv = [...sheet.inventory]; inv[i] = { ...it, qty: n }; update({ inventory: inv }); }} /></td>
                  <td><NumInput min={0} max={9999} value={it.weight} onChange={(n: number) => { const inv = [...sheet.inventory]; inv[i] = { ...it, weight: n }; update({ inventory: inv }); }} /></td>
                  <td><input type="checkbox" checked={!!it.equipped} onChange={(e) => { const inv = [...sheet.inventory]; inv[i] = { ...it, equipped: e.target.checked }; update({ inventory: inv }); }} /></td>
                  <td><button onClick={() => update({ inventory: sheet.inventory.filter((_: any, j: number) => j !== i) })}>Remover</button></td>
                </tr>))}</tbody></table>
              <button style={{ marginTop: 10 }} onClick={() => update({ inventory: [...sheet.inventory, { name: "Novo item", qty: 1, weight: 1, equipped: false }] })}>+ Adicionar item</button>
            </div>

            <div className="card"><h2>Habilidades</h2>
              <p className="muted">Especial da classe: <b>{d.cls.special || "—"}</b></p>
              <p className="muted">Magias na ficha: {sheet.abilities.filter((a: any) => a.kind === "Magia").length} · limite de preparadas: {d.preparadas}/dia.</p>
              {sheet.abilities.map((a: any, i: number) => (
                <p key={i}><span className="pill">{a.kind}{a.rank !== undefined ? ` R${a.rank}` : ""}</span> <b>{a.name}</b>{a.kind === "Magia" && a.rank > sheet.level && <span className="badge">† acima do teto do nível — só com ritual/feito ou aval do Mestre</span>} <span className="muted">{a.description}</span>{" "}
                  <button onClick={() => update({ abilities: sheet.abilities.filter((_: any, j: number) => j !== i) })}>Remover</button></p>
              ))}
              <label>Buscar magia ou técnica (306 magias · 224 técnicas)</label>
              <input placeholder="Ex.: chama, sombra, lâmina…" value={abilitySearch} onChange={(e) => setAbilitySearch(e.target.value)} />
              {abilitySearch.trim().length >= 2 && abilitiesFound.length === 0 && <p className="muted">Nenhum resultado para “{abilitySearch}”.</p>}
              {abilitiesFound.map((a: any, i: number) => (
                <p key={i}><span className="pill">{a.kind}{a.rank !== undefined ? ` R${a.rank}` : ""}</span> <b>{a.name}</b>{" "}
                  <span className="muted">{a.description}</span>{" "}
                  <button onClick={() => {
                    if (sheet.abilities.some((x: any) => x.kind === a.kind && x.name === a.name)) { flash(`${a.name} já está na ficha.`); return; }
                    if (a.kind === "Magia" && sheet.abilities.filter((x: any) => x.kind === "Magia").length >= d.preparadas) { flash(`Limite de magias preparadas atingido (${d.preparadas}/dia). Tire uma antes de adicionar outra.`); return; }
                    if (a.kind === "Magia" && a.rank > sheet.level) flash(`† ${a.name} é Rank ${a.rank}, acima do teto do nível ${sheet.level} — só com ritual/feito ou aval do Mestre.`);
                    update({ abilities: [...sheet.abilities, a] });
                  }}>Adicionar</button></p>
              ))}
            </div>

            <div className="card"><h2>Pacto e história</h2><div className="grid">
              <div><label>Guardião</label><select value={sheet.pactGuardian} onChange={(e) => update({ pactGuardian: e.target.value })}>{C.pactGuardians.map((g: any) => <option key={g.name}>{g.name}</option>)}</select></div>
              <div><label>Nível do pacto</label><NumInput min={0} max={10} value={sheet.pactLevel} onChange={(n: number) => update({ pactLevel: n })} /></div>
            </div>
            <label style={{ marginTop: 12 }}>História</label>
            <textarea rows={6} value={sheet.story} onChange={(e) => update({ story: e.target.value })} /></div>
          </section>
        )}

        {tab === "Enviar ao Mestre" && (
          <section><h1>ENVIAR AO MESTRE</h1>
            <div className="card">
              <h3>{(sheet.name || "Personagem sem nome").toUpperCase()}</h3>
              <p className="muted">{summary}<br />
                Perícias: {sheet.skills.join(", ") || "nenhuma escolhida ainda"}<br />
                Vocações: {sheet.vocations.map((v: any) => `${v.name} (${v.grade})`).join(", ") || "nenhuma"} · Pacto: {sheet.pactGuardian}, nível {sheet.pactLevel}<br />
                Atributos: {ATTRS.map(([k]: any) => `${k} ${sheet.attrs[k] >= 0 ? "+" : ""}${sheet.attrs[k]}`).join(" · ")}<br />
                História: {sheet.story || "ainda não escrita"}<br />
                Inventário: {sheet.inventory.length ? sheet.inventory.map((i: any) => i.name).join(", ") : "vazio"} · Carteira: {sheet.silver} prata{sheet.gold ? `, ${sheet.gold} ouro` : ""}<br />
                Habilidades: {sheet.abilities.map((a: any) => a.name).join(", ") || "nenhuma ainda"}</p>
              {!account?.approved ? (
                <p className="badge">🔒 Para enviar ao Mestre, sua conta precisa estar liberada. Vá em “Minha conta”, use o código de liberação ou aguarde o administrador — seu rascunho continua salvo e editável neste aparelho.</p>
              ) : (<>
              {sheetRow?.short_code && <p>Ficha enviada — aguardando o Aceite do Mestre! Código curto: <b className="gold">{sheetRow.short_code}</b></p>}
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button className="gold" onClick={async () => {
                  try { const r = await rpc("submitSheet", { sheet }); setSheetRow(r.sheet); flash(`Enviada! Código ${r.sheet.short_code} — aguardando Aceite.`); }
                  catch (e: any) { flash(e.message); }
                }}>Enviar ficha ao Mestre</button>
                <button onClick={() => navigator.clipboard.writeText(sheetRow?.short_code || fullCode)}>Copiar código</button>
                <a href={`https://wa.me/?text=${encodeURIComponent("Minha ficha de Lavender: " + summary + (sheetRow?.short_code ? " · Código " + sheetRow.short_code : ""))}`} target="_blank" rel="noreferrer">
                  <button>Mandar no WhatsApp</button></a>
                <button onClick={() => {
                  const blob = new Blob([JSON.stringify(sheet, null, 2)], { type: "application/json" });
                  const a = document.createElement("a"); a.href = URL.createObjectURL(blob);
                  a.download = `ficha-${sheet.name || "lavender"}.json`; a.click();
                }}>Baixar arquivo da ficha</button>
              </div>
              <label style={{ marginTop: 16 }}>Código completo da ficha</label>
              <textarea rows={4} readOnly value={fullCode} /></>)}
            </div>
          </section>
        )}

        {tab === "Regras" && (
          <section><h1>REGRAS RESUMIDAS · v2.1</h1>
            <div className="card"><p className="muted">O essencial para criar e jogar. O Livro Básico e o suplemento v2.1 mandam no resto — e o Mestre, acima de tudo.</p>
            <h3>Teste 2d10</h3><p className="muted">2d10 + atributo: 15+ sucesso completo, 10–14 sucesso com custo, 9 ou menos falha com complicação. Dois 10s: crítico. Dois 1s: falha crítica. Vantagem: 3d10, fique com os dois maiores; desvantagem: os dois menores.</p>
            <h3>Atributos</h3><p className="muted">1 ponto por nível, teto +3 (níveis 1–4), +4 (5–7), +5 (8–10). Dinheiro inicial de exploração: 60 prata para todos, sem bônus de linhagem.</p>
            <h3>Vida, Mana e Defesa</h3><p className="muted">Vida = 15 + Vigor×2 + 3 por nível acima do 1 + bônus da classe. Mana = 20 + Espírito×4 + 5 por nível acima do 1 + 15 por nível de pacto acima do 1 + bônus da classe. Defesa = 10 + Agilidade.</p>
            <h3>Magia, fadiga e corrupção</h3><p className="muted">Magias preparadas por dia conforme Espírito e Mente. Fadiga tem limite duro de 3 + Vigor: no limite, técnica não sai. Descanso curto apaga metade da Fadiga e recupera metade da Mana; descanso longo (noite) apaga a Fadiga toda e enche Vida e Mana. Perícias iniciais por idade: menos de 15 anos até 2; 15–25 anos 3; 26–39 anos 4; 40+ anos 5 (humano +1; origem e vocação principal somam por cima). Corrupção remove no máximo 1 por semana, por qualquer caminho. Especial da classe: 1× por descanso curto.</p>
            <h3>Aceite do Mestre</h3><p className="muted">Alterou a ficha? A alteração fica aguardando o Aceite do Mestre e só vira oficial quando ele aprova.</p></div>
          </section>
        )}

        {tab === "Administrador" && (
          <section><h1>★ ADMINISTRADOR</h1>
            {!isAdmin ? (
              <div className="card">
                <p className="muted">Área do Mestre. Entre por este mesmo link que os jogadores usam — é aqui que as fichas chegam.</p>
                {adminConfigured === null ? <>
                  <h3>{connError ? "Não consegui verificar o acesso" : "Verificando acesso…"}</h3>
                  {connError && <p className="muted">{connError}</p>}
                  <button className="gold" style={{ marginTop: 12 }} onClick={() => refresh()}>Tentar de novo</button>
                </> : !adminConfigured ? <>
                  <h3>Primeiro acesso do dono</h3>
                  <p className="muted">Digite o código de posse (variável ADMIN_SETUP_CODE do servidor) e defina sua senha de administrador. Visitante sem o código não vira admin.</p>
                  <label>Código de posse</label><input onChange={(e) => setForm({ ...form, setupCode: e.target.value })} />
                  <label>Nova senha do administrador</label><input type="password" onChange={(e) => setForm({ ...form, adminPassword: e.target.value })} />
                  <button className="gold" style={{ marginTop: 12 }} onClick={async () => {
                    try { const r = await rpc("adminSetup", { setupCode: form.setupCode, password: form.adminPassword });
                      setAdminConfigured(true); setIsAdmin(true); flash("Senha definida. Bem-vindo, Mestre!"); await refresh(); }
                    catch (e: any) { flash(e.message); }
                  }}>Definir senha e entrar</button>
                </> : <>
                  <label>Senha do administrador</label><input type="password" onChange={(e) => setForm({ ...form, adminPassword: e.target.value })} />
                  <button className="gold" style={{ marginTop: 12 }} onClick={async () => {
                    try { const r = await rpc("adminLogin", { password: form.adminPassword });
                      setAdminConfigured(true); setIsAdmin(true); flash("Bem-vindo, Mestre!"); await refresh(); }
                    catch (e: any) { flash(e.message); }
                  }}>Entrar</button>
                </>}
              </div>
            ) : !adminData ? (
              <div className="card">
                <p className="muted">{connError ? `Você está logado como Mestre, mas o painel não carregou: ${connError}` : "Carregando painel do Mestre…"}</p>
                <button className="gold" onClick={() => refresh()}>Carregar painel</button>
              </div>
            ) : (
              <>
                <p className="muted">{adminData.sheets.filter((s: any) => s.status === "aguardando_aceite").length} ficha(s) aguardando Aceite · {adminData.accounts.filter((a: any) => !a.approved).length} pedido(s) de acesso · online: {adminData.online.map((o: any) => o.label).join(", ") || "ninguém"}</p>
                <div className="card"><h2>Pedidos de acesso e contas</h2>
                  {adminData.accounts.map((a: any) => (
                    <p key={a.id}><b>{a.name}</b> (@{a.username}) — {a.approved ? "liberada" : "aguardando"}{" "}
                      <button onClick={async () => { await rpc("adminApproveAccount", { accountId: a.id, approved: !a.approved }); refresh(); }}>
                        {a.approved ? "Travar de novo" : "Liberar conta"}</button></p>
                  ))}
                  <button className="gold" onClick={async () => {
                    const r = await rpc("adminGenCode"); flash(`Código de liberação gerado: ${r.code} (uso único)`);
                  }}>Gerar código LAVENDER-XXXXXX</button>
                </div>
                <div className="card"><h2>Fichas recebidas</h2>
                  {adminData.sheets.length === 0 && <p className="muted">Nenhum envio registrado ainda.</p>}
                  {adminData.sheets.map((row: any) => {
                    const s = row.pending || row.official || {};
                    const changes = diff(row.official, row.pending);
                    return (
                      <div key={row.id} style={{ borderTop: "1px solid #2b2750", padding: "14px 0" }}>
                        <p><b>{s.name || "Sem nome"}</b> · {s.race} · {s.className} · Nível {s.level} — jogador {row.accounts?.name} (@{row.accounts?.username})<br />
                          <span className="badge">{row.status === "aguardando_aceite" ? "Aguardando Aceite" : row.status}</span>{" "}
                          <span className="muted">código {row.short_code} · atualizado {new Date(row.updated_at).toLocaleString("pt-BR")}</span></p>
                        {row.status === "aguardando_aceite" && changes.length > 0 && (
                          <ul className="muted">{changes.map((c: string, i: number) => <li key={i}>{c}</li>)}</ul>
                        )}
                        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                          {row.status === "aguardando_aceite" && <>
                            <button className="gold" onClick={async () => { try { await rpc("adminAccept", { sheetId: row.id, baseVersion: row.version }); flash("Aceite dado!"); refresh(); } catch (e: any) { flash(e.message); } }}>Aceite</button>
                            <button onClick={async () => { try { await rpc("adminReject", { sheetId: row.id, baseVersion: row.version }); flash("Atualização recusada."); refresh(); } catch (e: any) { flash(e.message); } }}>Recusar atualização</button>
                          </>}
                          <button onClick={() => { setSheet(sanitize(s)); setTab("Minha ficha"); flash("Ficha aberta para edição como Mestre — salve pelo botão abaixo na ficha."); }}>Abrir / editar como Mestre</button>
                          <button onClick={async () => { try { await rpc("adminEditSheet", { sheetId: row.id, sheet, baseVersion: row.version }); flash("Ficha atualizada pelo Mestre e aceita."); refresh(); } catch (e: any) { flash(e.message); } }}>Salvar edição atual como oficial</button>
                        </div>
                      </div>
                    );
                  })}
                </div>
                <div className="card"><h2>Histórico e abrir por código</h2>
                  <p className="muted">Envios, aceites, recusas e edições suas ficam registrados aqui.</p>
                  <div style={{ display: "flex", gap: 8 }}>
                    <input placeholder="FICHA-XXXXXX" onChange={(e) => setForm({ ...form, openCode: e.target.value })} />
                    <button className="gold" onClick={async () => {
                      try { const r = await rpc("openCode", { code: form.openCode }); setSheet(sanitize(r.sheet.pending || r.sheet.official)); setTab("Minha ficha"); }
                      catch (e: any) { flash(e.message); }
                    }}>Abrir ficha</button>
                  </div>
                  {adminData.history.map((h: any) => (
                    <p key={h.id} className="muted">{new Date(h.created_at).toLocaleString("pt-BR")} · {h.kind} · {h.short_code || ""}</p>
                  ))}
                </div>
                <div className="card"><h2>Trocar senha do administrador</h2>
                  <label>Nova senha</label><input type="password" onChange={(e) => setForm({ ...form, newAdminPassword: e.target.value })} />
                  <button style={{ marginTop: 12 }} onClick={async () => {
                    try { await rpc("adminChangePassword", { password: form.newAdminPassword }); setIsAdmin(false); setAdminConfigured(true); setAdminData(null); flash("Senha trocada. Entre de novo."); }
                    catch (e: any) { flash(e.message); }
                  }}>Trocar senha do administrador</button>
                </div>
              </>
            )}
          </section>
        )}
      </main>
      <footer className="wrap muted" style={{ textAlign: "center", paddingBottom: 32 }}>
        Lavender — Cinco Portões, Um Pacto · regras v2.1 · Vida {d.vida} · Mana {d.mana} · Defesa {d.defesa} · Carga {d.carga}/{d.cargaMax} — calculados sozinhos na sua ficha.
      </footer>
    </div>
  );
}

function AttrEditor({ sheet, update, rollTest, enforceBudget }: any) {
  const budgetFull = attrUsed(sheet) >= attrBudget(sheet);
  return (
    <div className="grid">
      {ATTRS.map(([sigla, nome, desc]: any) => (
        <div className="card" key={sigla} style={{ margin: 0 }}>
          <label>{nome} · {sigla}</label>
          <div className="stat">{sheet.attrs[sigla] >= 0 ? "+" : ""}{sheet.attrs[sigla]}</div>
          <p className="muted">{desc}</p>
          <div style={{ display: "flex", gap: 6, justifyContent: "center" }}>
            <button disabled={sheet.attrs[sigla] <= attrFloor(sheet)} title={`Piso ${attrFloor(sheet)}`} onClick={() => update({ attrs: { ...sheet.attrs, [sigla]: Math.max(sheet.attrs[sigla] - 1, attrFloor(sheet)) } })}>−</button>
            <button onClick={() => rollTest(sigla)}>2d10 {sheet.attrs[sigla] >= 0 ? "+" : ""}{sheet.attrs[sigla]}</button>
            <button disabled={sheet.attrs[sigla] >= capFor(sheet.level) || (enforceBudget && budgetFull)} title={enforceBudget && budgetFull ? "Orçamento de pontos cheio — tire um ponto de outro atributo" : `Teto +${capFor(sheet.level)}`} onClick={() => update({ attrs: { ...sheet.attrs, [sigla]: Math.min(sheet.attrs[sigla] + 1, capFor(sheet.level)) } })}>+</button>
          </div>
        </div>
      ))}
    </div>
  );
}

function SkillPicker({ sheet, update }: any) {
  const [q, setQ] = useState("");
  const list = C.skills.filter((s: any) => s.name.toLowerCase().includes(q.toLowerCase()));
  return (
    <div>
      <p className="muted">{C.skills.length} perícias no catálogo · {sheet.skills.length} escolhida(s) · iniciais pela idade{ /humano/i.test(sheet.race || "") ? " (+1 humano)" : ""}: <b>{skillAllowance(sheet)}</b> (origem +1 e vocação principal +2 somam por cima)</p>
      {sheet.skills.length > skillAllowance(sheet) + 3 && <p className="badge">⚠ Perícias acima do inicial esperado ({skillAllowance(sheet)} + origem/vocação) — confira com o Mestre.</p>}
      <input placeholder="Buscar perícia…" value={q} onChange={(e) => setQ(e.target.value)} />
      <div style={{ marginTop: 10 }}>
        {q.trim() && list.length === 0 && <p className="muted">Nenhum resultado para “{q}”.</p>}
        {list.map((s: any) => {
          const on = sheet.skills.includes(s.name);
          return (
            <button key={s.name} className={on ? "gold" : ""} style={{ margin: 3 }} title={s.description}
              onClick={() => update({ skills: on ? sheet.skills.filter((x: string) => x !== s.name) : [...sheet.skills, s.name] })}>
              {s.name}{s.attribute ? ` (${s.attribute})` : ""}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function VocationPicker({ sheet, update, search, setSearch, list }: any) {
  const grades = ["Aprendiz", "Praticante", "Mestre"];
  const chosenNames = sheet.vocations.map((x: any) => x.name);
  const ordered = [...C.vocations.filter((v: any) => chosenNames.includes(v.name)), ...list.filter((v: any) => !chosenNames.includes(v.name))];
  return (
    <div>
      <input placeholder="Ex.: forja, mar, livros, cozinha…" value={search} onChange={(e) => setSearch(e.target.value)} />
      <p className="muted">{C.vocations.length} vocações no catálogo · {sheet.vocations.length} escolhida(s) · sem limite</p>
      {search.trim() && list.length === 0 && <p className="muted">Nenhum resultado para “{search}”{chosenNames.length ? " — suas vocações escolhidas continuam no topo" : ""}.</p>}
      <div className="grid">
        {ordered.map((v: any) => {
          const chosen = sheet.vocations.find((x: any) => x.name === v.name);
          return (
            <div className="card" key={v.name} style={{ margin: 0 }}>
              <label>{v.category}</label><h3 style={{ margin: "4px 0" }}>{v.name}</h3>
              <p className="muted">{v.description}</p>
              {chosen ? (
                <div style={{ display: "flex", gap: 6 }}>
                  <select value={chosen.grade} onChange={(e) => update({ vocations: sheet.vocations.map((x: any) => x.name === v.name ? { ...x, grade: e.target.value } : x) })}>
                    {grades.map((g) => <option key={g}>{g}</option>)}
                  </select>
                  <button onClick={() => update({ vocations: sheet.vocations.filter((x: any) => x.name !== v.name) })}>Tirar</button>
                </div>
              ) : (
                <button onClick={() => update({ vocations: [...sheet.vocations, { name: v.name, grade: "Aprendiz" }] })}>+ Adicionar vocação</button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
