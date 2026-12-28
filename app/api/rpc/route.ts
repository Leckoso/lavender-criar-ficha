import { NextRequest, NextResponse } from "next/server";
import { db, sha, hashPassword, checkPassword, newToken, normCode, shortCode, cookieOpts } from "@/lib/server";

export const dynamic = "force-dynamic";
const ok = (data: any = {}) => NextResponse.json({ ok: true, ...data });
const err = (msg: string, status = 400) => NextResponse.json({ ok: false, error: msg }, { status });

function check(error: any, contexto: string) {
  if (error) throw new Error(`${contexto}: ${error.message || "erro no banco de dados"}`);
}
// Lê a configuração do administrador. Se a linha id=1 não existir
// (schema rodado parcialmente, por exemplo), cria na hora — sem isso o
// "primeiro acesso" voltava para sempre e a senha nunca era gravada.
async function adminConfig(supa: any) {
  const { data, error } = await supa.from("admin_config").select("*").eq("id", 1).maybeSingle();
  check(error, "Não consegui ler a configuração do administrador");
  if (data) return data;
  const { data: created, error: insErr } = await supa.from("admin_config")
    .upsert({ id: 1 }, { onConflict: "id" }).select().single();
  check(insErr, "Não consegui criar a configuração do administrador");
  return created;
}
async function accountFrom(req: NextRequest) {
  const token = req.cookies.get("lav_session")?.value;
  if (!token) return null;
  const { data, error } = await db().from("sessions").select("*, accounts(*)").eq("token_hash", sha(token)).maybeSingle();
  check(error, "Não consegui ler a sessão");
  if (!data || new Date(data.expires_at) < new Date()) return null;
  return data.accounts;
}
async function isAdmin(req: NextRequest) {
  const token = req.cookies.get("lav_admin")?.value;
  if (!token) return false;
  const { data, error } = await db().from("admin_sessions").select("*").eq("token_hash", sha(token)).maybeSingle();
  check(error, "Não consegui ler a sessão do administrador");
  return !!data && new Date(data.expires_at) > new Date();
}
async function startAdminSession(supa: any) {
  const token = newToken();
  const { error } = await supa.from("admin_sessions")
    .insert({ token_hash: sha(token), expires_at: new Date(Date.now() + 30 * 864e5).toISOString() });
  check(error, "Não consegui criar a sessão do administrador");
  return token;
}
async function touch(id: string, label: string) {
  await db().from("presence").upsert({ id, label, last_seen: new Date().toISOString() });
}
async function sheetOf(accountId: string) {
  const { data, error } = await db().from("sheets").select("*").eq("account_id", accountId).maybeSingle();
  check(error, "Não consegui ler a ficha");
  return data;
}
const publicAccount = (a: any) => a && ({ id: a.id, name: a.name, username: a.username, approved: a.approved });

export async function POST(req: NextRequest) {
  try {
    const { action, ...p } = await req.json();
    const supa = db();

    if (action === "me") {
      const acc = await accountFrom(req);
      const admin = await isAdmin(req);
      const cfg = await adminConfig(supa);
      if (acc) await touch("acc:" + acc.id, acc.name);
      if (admin) await touch("admin", "Mestre");
      const sheet = acc ? await sheetOf(acc.id) : null;
      return ok({ account: publicAccount(acc), sheet, isAdmin: admin, adminConfigured: !!cfg?.password_hash });
    }

    if (action === "register") {
      const username = (p.username || "").trim().toLowerCase();
      if (!p.name || !username || (p.password || "").length < 6) return err("Preencha nome, usuário e senha (mínimo 6 caracteres).");
      const { data: acc, error } = await supa.from("accounts")
        .insert({ name: p.name.trim(), username, password_hash: hashPassword(p.password) }).select().single();
      if (error) return err("Usuário já existe ou dados inválidos.");
      const token = newToken();
      await supa.from("sessions").insert({ account_id: acc.id, token_hash: sha(token), expires_at: new Date(Date.now() + 30 * 864e5).toISOString() });
      const res = ok({ account: publicAccount(acc) });
      res.cookies.set("lav_session", token, cookieOpts);
      return res;
    }

    if (action === "login") {
      const { data: acc } = await supa.from("accounts").select("*").eq("username", (p.username || "").trim().toLowerCase()).maybeSingle();
      if (!acc || !checkPassword(p.password || "", acc.password_hash)) return err("Usuário ou senha incorretos.", 401);
      const token = newToken();
      await supa.from("sessions").insert({ account_id: acc.id, token_hash: sha(token), expires_at: new Date(Date.now() + 30 * 864e5).toISOString() });
      const res = ok({ account: publicAccount(acc), sheet: await sheetOf(acc.id) });
      res.cookies.set("lav_session", token, cookieOpts);
      return res;
    }

    if (action === "logout") {
      const res = ok();
      res.cookies.set("lav_session", "", { ...cookieOpts, maxAge: 0 });
      res.cookies.set("lav_admin", "", { ...cookieOpts, maxAge: 0 });
      return res;
    }

    if (action === "unlock") {
      const acc = await accountFrom(req);
      if (!acc) return err("Entre na conta primeiro.", 401);
      const code = normCode(p.code || "");
      const universal = normCode(process.env.UNIVERSAL_UNLOCK_CODE || "");
      let valid = !!universal && code === universal;
      if (!valid) {
        const { data: row } = await supa.from("unlock_codes").select("*").eq("code_hash", sha(code)).maybeSingle();
        if (row && !row.used_at) {
          valid = true;
          await supa.from("unlock_codes").update({ used_by: acc.id, used_at: new Date().toISOString() }).eq("id", row.id);
        }
      }
      if (!valid) return err("Código de liberação inválido.");
      await supa.from("accounts").update({ approved: true }).eq("id", acc.id);
      return ok({ account: { ...publicAccount(acc), approved: true } });
    }

    if (action === "saveSheet" || action === "submitSheet") {
      const acc = await accountFrom(req);
      if (!acc) return err("Entre na conta para salvar a ficha.", 401);
      if (action === "submitSheet" && !acc.approved) return err("Conta ainda não liberada pelo administrador.");
      const existing = await sheetOf(acc.id);
      if (existing && p.baseVersion && existing.version !== p.baseVersion && existing.status === "aceita")
        return err("A ficha oficial mudou (o Mestre mexeu). Recarregue para ver a versão atual antes de alterar.", 409);
      const code = existing?.short_code || shortCode("FICHA");
      const row = {
        account_id: acc.id, pending: p.sheet, short_code: code,
        status: action === "submitSheet" || existing?.official ? "aguardando_aceite" : "rascunho",
        version: (existing?.version || 0) + 1, updated_at: new Date().toISOString(),
      };
      const { data: sheet, error } = existing
        ? await supa.from("sheets").update(row).eq("id", existing.id).select().single()
        : await supa.from("sheets").insert(row).select().single();
      if (error) return err(error.message);
      if (action === "submitSheet")
        await supa.from("submissions").insert({ sheet_id: sheet.id, account_id: acc.id, kind: "envio", snapshot: p.sheet, short_code: code });
      return ok({ sheet });
    }

    if (action === "openCode") {
      const { data: sheet } = await supa.from("sheets").select("*, accounts(name,username)")
        .eq("short_code", (p.code || "").trim().toUpperCase()).maybeSingle();
      if (!sheet) return err("Código não encontrado.");
      return ok({ sheet });
    }

    if (action === "pulse") {
      const acc = await accountFrom(req);
      const admin = await isAdmin(req);
      if (acc) await touch("acc:" + acc.id, acc.name);
      if (admin) await touch("admin", "Mestre");
      const since = new Date(Date.now() - 20000).toISOString();
      const { data: online, error: onlineErr } = await supa.from("presence").select("*").gte("last_seen", since);
      check(onlineErr, "Não consegui ler a presença");
      const sheet = acc ? await sheetOf(acc.id) : null;
      let pendingCount = 0;
      if (admin) {
        const { count } = await supa.from("sheets").select("*", { count: "exact", head: true }).eq("status", "aguardando_aceite");
        pendingCount = count || 0;
      }
      const cfg = await adminConfig(supa);
      return ok({ online: online || [], sheetStatus: sheet?.status, sheetVersion: sheet?.version, pendingCount, isAdmin: admin, adminConfigured: !!cfg?.password_hash, at: Date.now() });
    }

    // ---------- Administrador ----------
    if (action === "adminSetup") {
      const cfg = await adminConfig(supa);
      if (cfg?.password_hash) return err("Senha do administrador já definida. Entre com ela.");
      if (!process.env.ADMIN_SETUP_CODE || normCode(p.setupCode || "") !== normCode(process.env.ADMIN_SETUP_CODE))
        return err("Código de posse inválido. Ele fica nas variáveis de ambiente do servidor (ADMIN_SETUP_CODE).", 403);
      if ((p.password || "").length < 6) return err("Senha do administrador: mínimo 6 caracteres.");
      const { data: saved, error: saveErr } = await supa.from("admin_config")
        .upsert({ id: 1, password_hash: hashPassword(p.password), updated_at: new Date().toISOString() }, { onConflict: "id" })
        .select().single();
      check(saveErr, "Não consegui gravar a senha do administrador");
      if (!saved?.password_hash) throw new Error("A senha do administrador não foi gravada no banco. Confira a chave secreta do Supabase nas variáveis da Vercel.");
      const token = await startAdminSession(supa);
      const res = ok({ isAdmin: true, adminConfigured: true });
      res.cookies.set("lav_admin", token, cookieOpts);
      return res;
    }
    if (action === "adminLogin") {
      const cfg = await adminConfig(supa);
      if (!cfg?.password_hash) return err("Administrador ainda não configurado neste link.");
      if (!checkPassword(p.password || "", cfg.password_hash)) return err("Senha incorreta.", 401);
      const token = await startAdminSession(supa);
      const res = ok({ isAdmin: true, adminConfigured: true });
      res.cookies.set("lav_admin", token, cookieOpts);
      return res;
    }

    if (action.startsWith("admin")) {
      if (!(await isAdmin(req))) return err("Acesso de administrador necessário.", 403);

      if (action === "adminData") {
        const [accountsR, sheetsR, historyR, onlineR] = await Promise.all([
          supa.from("accounts").select("id,name,username,approved,created_at").order("created_at", { ascending: false }),
          supa.from("sheets").select("*, accounts(name,username)").order("updated_at", { ascending: false }),
          supa.from("submissions").select("*").order("created_at", { ascending: false }).limit(50),
          supa.from("presence").select("*").gte("last_seen", new Date(Date.now() - 20000).toISOString()),
        ]);
        check(accountsR.error, "Não consegui ler as contas");
        check(sheetsR.error, "Não consegui ler as fichas");
        check(historyR.error, "Não consegui ler o histórico");
        check(onlineR.error, "Não consegui ler a presença");
        return ok({ accounts: accountsR.data || [], sheets: sheetsR.data || [], history: historyR.data || [], online: onlineR.data || [] });
      }
      if (action === "adminAccept" || action === "adminReject" || action === "adminEditSheet") {
        const { data: sheet } = await supa.from("sheets").select("*").eq("id", p.sheetId).single();
        if (!sheet) return err("Ficha não encontrada.");
        if (p.baseVersion && sheet.version !== p.baseVersion)
          return err("A ficha mudou depois que você viu. Recarregue a lista.", 409);
        const patch: any = { version: sheet.version + 1, updated_at: new Date().toISOString() };
        if (action === "adminAccept") { patch.official = sheet.pending; patch.status = "aceita"; }
        if (action === "adminReject") { patch.pending = sheet.official; patch.status = sheet.official ? "aceita" : "recusada"; }
        if (action === "adminEditSheet") { patch.official = p.sheet; patch.pending = p.sheet; patch.status = "aceita"; }
        const { data: updated, error } = await supa.from("sheets").update(patch).eq("id", sheet.id).select().single();
        if (error) return err(error.message);
        await supa.from("submissions").insert({
          sheet_id: sheet.id, account_id: sheet.account_id,
          kind: action === "adminAccept" ? "aceite" : action === "adminReject" ? "recusa" : "edicao_mestre",
          snapshot: patch.official, short_code: sheet.short_code,
        });
        return ok({ sheet: updated });
      }
      if (action === "adminApproveAccount") {
        await supa.from("accounts").update({ approved: !!p.approved }).eq("id", p.accountId);
        return ok();
      }
      if (action === "adminGenCode") {
        const code = shortCode("LAVENDER");
        await supa.from("unlock_codes").insert({ code_hash: sha(normCode(code)) });
        return ok({ code });
      }
      if (action === "adminChangePassword") {
        if ((p.password || "").length < 6) return err("Senha: mínimo 6 caracteres.");
        const { error: pwErr } = await supa.from("admin_config")
          .upsert({ id: 1, password_hash: hashPassword(p.password), updated_at: new Date().toISOString() }, { onConflict: "id" });
        check(pwErr, "Não consegui trocar a senha do administrador");
        const { error: delErr } = await supa.from("admin_sessions").delete().neq("id", "00000000-0000-0000-0000-000000000000");
        check(delErr, "Não consegui encerrar as sessões do administrador");
        return ok({ isAdmin: false, adminConfigured: true });
      }
    }

    return err("Ação desconhecida.");
  } catch (e: any) {
    return err(e.message || "Erro no servidor.", 500);
  }
}
