/* Sublimarte PDV — CRM (gestão de clientes)
   Usa a conexão com a nuvem (Supabase) e a sessão de administrador que o index.html já criou,
   através de window.SublimarteCRM.pdv. Não cria login nem guarda chaves. */
(function () {
    "use strict";
    var API = window.SublimarteCRM = window.SublimarteCRM || {};
    var MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
    var MESES_LONGOS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
    var TIPOS_HOJE = { lembrete: "Lembrete", aniversario: "Aniversário", data: "Data especial", orcamento: "Orçamento", sumido: "Sumido" };
    var LOJA = "Sublimarte Personalização";

    var crm = {
        vista: "lista", lista: [], hoje: [], carregando: false, erro: "", erroHoje: "", busca: "", filtro: "todos",
        listaVelha: true, fichaId: null, ficha: null, fichaErro: "", fichaCarregando: false, novoOrc: false, pedido: 0
    };

    // ---------- utilidades ----------
    function pdv() { return API.pdv || {}; }
    function db() { return pdv().cliente ? pdv().cliente() : null; }
    function toast(m) { if (pdv().toast) pdv().toast(m); }
    function raiz() { return document.getElementById("crm-raiz"); }
    function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
    function norm(s) { return String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, ""); }
    function digitos(s) { return String(s || "").replace(/\D/g, ""); }
    var fmtBRL = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
    function dinheiro(v) { return fmtBRL.format(Number(v) || 0); }
    function pad(n) { return (n < 10 ? "0" : "") + n; }
    function paraData(s) {
        if (!s) return null;
        var m = String(s).match(/^(\d{4})-(\d{2})-(\d{2})$/);
        if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
        var d = new Date(s);
        return isNaN(d.getTime()) ? null : d;
    }
    function dataBR(s) { var d = paraData(s); return d ? pad(d.getDate()) + "/" + pad(d.getMonth() + 1) + "/" + d.getFullYear() : "—"; }
    function diasDesde(s) {
        var d = paraData(s); if (!d) return null;
        var a = new Date(); a.setHours(0, 0, 0, 0);
        var b = new Date(d.getFullYear(), d.getMonth(), d.getDate());
        return Math.round((a - b) / 86400000);
    }
    function haDias(n) { return n == null ? "" : n <= 0 ? "hoje" : n === 1 ? "ontem" : "há " + n + " dias"; }
    function hojeISO() { var d = new Date(); return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
    function fone(t) {
        var d = digitos(t);
        if (d.length >= 12 && d.slice(0, 2) === "55") d = d.slice(2);
        if (d.length === 11) return "(" + d.slice(0, 2) + ") " + d.slice(2, 7) + "-" + d.slice(7);
        if (d.length === 10) return "(" + d.slice(0, 2) + ") " + d.slice(2, 6) + "-" + d.slice(6);
        return d;
    }
    function waLink(numero, texto) {
        var d = digitos(numero);
        if (!d) return "";
        if (!(d.slice(0, 2) === "55" && (d.length === 12 || d.length === 13))) d = "55" + d;
        if (d.length < 12) return "";
        return "https://wa.me/" + d + (texto ? "?text=" + encodeURIComponent(texto) : "");
    }
    function primeiroNome(n) { return String(n || "").trim().split(/\s+/)[0] || ""; }
    function iniciais(n) {
        var p = String(n || "").trim().split(/\s+/).filter(Boolean);
        if (!p.length) return "?";
        return ((p[0][0] || "") + (p.length > 1 ? p[p.length - 1][0] : "")).toUpperCase();
    }
    function etiquetas(c) { return Array.isArray(c && c.etiquetas) ? c.etiquetas.filter(Boolean) : []; }
    function chipsEtq(c, comTipo) {
        var h = etiquetas(c).map(function (e) { return '<span class="crm-etq">' + esc(e) + '</span>'; }).join("");
        if (comTipo) h += '<span class="crm-etq' + (c.tipo === "empresa" ? " empresa" : "") + '">' + (c.tipo === "empresa" ? "🏢 Empresa" : "👤 Pessoa") + '</span>';
        else if (c.tipo === "empresa") h = '<span class="crm-etq empresa">🏢 Empresa</span>' + h;
        return h;
    }
    function nomeMes(dia, mes) { var m = Number(mes); if (!m) return ""; return dia ? pad(Number(dia)) + "/" + pad(m) : MESES[m - 1]; }
    function enderecoTxt(e) {
        if (!e) return "";
        if (typeof e === "string") return e;
        if (typeof e === "object") {
            var partes = [e.rua || e.logradouro, e.numero, e.bairro, e.cidade, e.uf || e.estado].filter(Boolean);
            return partes.join(", ");
        }
        return "";
    }
    function msgErro(err, padrao) {
        var m = String((err && (err.message || err.details)) || "");
        if (/admin|permiss|denied|autoriz/i.test(m) || (err && err.code === "42501")) return "Esta conta não tem acesso de administrador aos clientes.";
        if (/fetch|network|Failed/i.test(m)) return "Sem conexão agora. Confira a internet e tente de novo.";
        return padrao;
    }
    function semLogin() { return "Entre na nuvem (aba 🌐 Multi-Dispositivo) com a conta de administrador para ver os clientes."; }
    function caixaErro(txt, acao) {
        return '<div class="crm-erro" role="alert">' + esc(txt) + '<div style="margin-top: 8px; display: flex; gap: 6px; flex-wrap: wrap;">' +
            (acao === "login" ? '<button type="button" class="btn btn-outline btn-sm" data-tab="cloud">🌐 Ir para Multi-Dispositivo</button>' : '') +
            '<button type="button" class="btn btn-outline btn-sm" data-crm-acao="' + (acao === "ficha" ? "recarregar-ficha" : "recarregar") + '">Tentar de novo</button></div></div>';
    }

    // ---------- mensagens prontas de WhatsApp ----------
    function mensagem(tipo, nome, extra) {
        var n = primeiroNome(nome); n = n ? ", " + n : "";
        if (tipo === "aniversario") return "Oi" + n + "! Aqui é da " + LOJA + " 🎉 Passando para te desejar um feliz aniversário, com muita saúde e alegria! Se quiser comemorar ou presentear alguém, a gente faz um presente personalizado com a sua cara: caneca, camiseta, almofada, quadro… É só me chamar que montamos uma ideia especial 💜";
        if (tipo === "orcamento") return "Oi" + n + ", tudo bem? Aqui é da " + LOJA + ". Passando para saber se ficou alguma dúvida sobre o orçamento" + (extra ? " de " + extra : "") + " que te enviei. Posso ajustar alguma coisa ou já deixamos agendado?";
        if (tipo === "sumido") return "Oi" + n + ", quanto tempo! Aqui é da " + LOJA + " 😊 Chegaram novidades por aqui: produtos personalizados novos e ideias para presentes e eventos. Quer que eu te mande algumas opções?";
        return "Oi" + n + ", tudo bem? Aqui é da " + LOJA + ". Como posso te ajudar?";
    }
    function botaoWa(numero, texto, rotulo, nome, pequeno) {
        var href = waLink(numero, texto);
        if (!href) return '<span class="crm-sub">Sem WhatsApp</span>';
        return '<a class="btn crm-wa' + (pequeno ? " btn-sm" : "") + '" href="' + esc(href) + '" target="_blank" rel="noopener" aria-label="' + esc(rotulo + (nome ? " — " + nome : "") + " (abre em nova aba)") + '">💬 ' + esc(rotulo) + '</a>';
    }

    // ---------- dados ----------
    async function carregarLista() {
        var cli = db(), meu = ++crm.pedido;
        crm.erro = ""; crm.erroHoje = "";
        if (!cli) { crm.lista = []; crm.hoje = []; crm.erro = "login"; crm.carregando = false; if (crm.vista === "lista") desenharLista(); return; }
        crm.carregando = true; if (crm.vista === "lista") desenharLista();
        var r1, r2;
        try { var rs = await Promise.all([cli.rpc("crm_clientes"), cli.rpc("crm_hoje")]); r1 = rs[0]; r2 = rs[1]; }
        catch (e) { r1 = { error: e }; r2 = { error: e }; }
        if (meu !== crm.pedido) return;
        crm.carregando = false;
        if (r1.error) { crm.lista = []; crm.erro = msgErro(r1.error, "Não consegui carregar os clientes agora."); }
        else { crm.lista = Array.isArray(r1.data) ? r1.data : []; crm.listaVelha = false; }
        if (r2.error) { crm.hoje = []; crm.erroHoje = msgErro(r2.error, "Não consegui carregar a lista de hoje."); }
        else crm.hoje = Array.isArray(r2.data) ? r2.data : [];
        if (crm.vista === "lista") desenharLista();
    }
    async function carregarFicha(id, silencioso) {
        var cli = db();
        crm.fichaId = id; crm.fichaErro = "";
        if (!cli) { crm.fichaErro = semLogin(); crm.ficha = null; desenharFicha(); return; }
        if (!silencioso) { crm.ficha = null; crm.fichaCarregando = true; desenharFicha(); }
        var r;
        try { r = await cli.rpc("crm_cliente", { p_id: id }); } catch (e) { r = { error: e }; }
        if (crm.fichaId !== id) return;
        crm.fichaCarregando = false;
        if (r.error || !r.data) { crm.fichaErro = msgErro(r.error, "Não consegui abrir a ficha deste cliente agora."); if (!silencioso) crm.ficha = null; }
        else crm.ficha = r.data;
        if (crm.vista === "ficha") desenharFicha();
    }

    // ---------- TELA 1: lista ----------
    function sumido(c) { var d = diasDesde(c.ultima); return d != null && d > 90; }
    function compraNoMes(c) { var d = paraData(c.ultima), a = new Date(); return !!d && d.getMonth() === a.getMonth() && d.getFullYear() === a.getFullYear(); }
    function anivNoMes(c) { var d = paraData(c.aniversario); return !!d && d.getMonth() === new Date().getMonth(); }
    function filtrar() {
        var q = norm(crm.busca), qd = digitos(crm.busca), f = crm.filtro;
        return crm.lista.filter(function (c) {
            if (f === "empresas" && c.tipo !== "empresa") return false;
            if (f === "aniv" && !anivNoMes(c)) return false;
            if (f === "orc" && !(Number(c.orcamentos_abertos) > 0)) return false;
            if (f === "sumidos" && !sumido(c)) return false;
            if (f === "pend" && !(pagInfo(c).falta > 0.004)) return false;
            if (f.indexOf("etq:") === 0) { var alvo = f.slice(4); if (!etiquetas(c).some(function (e) { return norm(e) === alvo; })) return false; }
            if (!q) return true;
            if (norm(c.nome).indexOf(q) > -1) return true;
            if (qd.length >= 3 && digitos(c.whatsapp).indexOf(qd) > -1) return true;
            return etiquetas(c).some(function (e) { return norm(e).indexOf(q) > -1; });
        }).sort(function (a, b) {
            var da = paraData(a.ultima), dbb = paraData(b.ultima);
            if (da && dbb) return dbb - da; if (da) return -1; if (dbb) return 1;
            return String(a.nome || "").localeCompare(String(b.nome || ""), "pt-BR");
        });
    }
    function listaEtiquetas() {
        var cont = {}, nomes = {};
        crm.lista.forEach(function (c) { etiquetas(c).forEach(function (e) { var k = norm(e); cont[k] = (cont[k] || 0) + 1; if (!nomes[k]) nomes[k] = e; }); });
        return Object.keys(cont).sort(function (a, b) { return cont[b] - cont[a] || a.localeCompare(b); }).map(function (k) { return { chave: k, nome: nomes[k], n: cont[k] }; });
    }
    function desenharLista() {
        var el = raiz(); if (!el || crm.vista !== "lista") return;
        if (!el.querySelector("#crm-lista-tela")) {
            el.innerHTML =
                '<div class="crm" id="crm-lista-tela">' +
                    '<div class="crm-topo"><div><h2>👥 Clientes</h2><p>Quem compra, quanto gasta e quem chamar hoje.</p></div>' +
                    '<div class="crm-acoes"><button type="button" class="btn btn-primary btn-sm" data-crm-acao="novo-cliente">➕ Cadastrar cliente</button>' +
                    '<button type="button" class="btn btn-outline btn-sm" data-cli-abrir="1" title="Editar nome e WhatsApp, senha nova do site, convites e exclusão">🔑 Cadastros e contas do site</button>' +
                    '<button type="button" class="btn btn-outline btn-sm" data-crm-acao="recarregar">🔄 Atualizar</button></div></div>' +
                    '<div class="crm-nums" id="crm-nums" aria-live="polite"></div>' +
                    '<div class="crm-grade">' +
                        '<div class="card crm-lista-card">' +
                            '<div class="crm-busca">' +
                                '<label for="crm-busca" style="position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0);">Buscar cliente por nome, WhatsApp ou etiqueta</label>' +
                                '<input type="search" id="crm-busca" placeholder="🔎 Buscar por nome, WhatsApp ou etiqueta" autocomplete="off">' +
                                '<div class="crm-chips" id="crm-chips" role="group" aria-label="Filtrar clientes"></div>' +
                            '</div>' +
                            '<div class="crm-cab" aria-hidden="true"><span>Cliente</span><span>Etiquetas</span><span>Última compra</span><span>Total gasto</span><span></span></div>' +
                            '<div id="crm-linhas" aria-live="polite"></div>' +
                        '</div>' +
                        '<aside class="card crm-hoje" aria-labelledby="crm-hoje-tit">' +
                            '<div class="card-header"><strong id="crm-hoje-tit">📞 Para chamar hoje</strong><span class="crm-sub" id="crm-hoje-qtd"></span></div>' +
                            '<div class="crm-hoje-lista" id="crm-hoje-lista"></div>' +
                        '</aside>' +
                    '</div>' +
                '</div>';
        }
        var b = document.getElementById("crm-busca"); if (b.value !== crm.busca) b.value = crm.busca;
        desenharNums(); desenharChips(); desenharLinhas(); desenharHoje();
    }
    function desenharNums() {
        var el = document.getElementById("crm-nums"); if (!el) return;
        if (crm.carregando || crm.erro) { el.innerHTML = ""; el.style.display = "none"; return; }
        el.style.display = "";
        var mes = crm.lista.filter(compraNoMes).length;
        var orc = crm.lista.reduce(function (a, c) { return a + (Number(c.orcamentos_abertos) || 0); }, 0);
        var sum = crm.lista.filter(sumido).length;
        function n(rot, v, cls) { return '<div class="crm-num ' + (cls || "") + '"><span>' + rot + '</span><b>' + v.toLocaleString("pt-BR") + '</b></div>'; }
        el.innerHTML = n("Clientes cadastrados", crm.lista.length, "destaque") + n("Compraram em " + MESES_LONGOS[new Date().getMonth()], mes) + n("Orçamentos em aberto", orc) + n("Sem comprar há +90 dias", sum, sum ? "alerta" : "");
    }
    function desenharChips() {
        var el = document.getElementById("crm-chips"); if (!el) return;
        if (crm.carregando || crm.erro) { el.innerHTML = ""; return; }
        var ops = [["todos", "Todos", crm.lista.length], ["empresas", "🏢 Empresas", crm.lista.filter(function (c) { return c.tipo === "empresa"; }).length]];
        listaEtiquetas().forEach(function (e) { ops.push(["etq:" + e.chave, "🏷️ " + e.nome, e.n]); });
        ops.push(["aniv", "🎂 Aniversariantes do mês", crm.lista.filter(anivNoMes).length]);
        ops.push(["orc", "📝 Com orçamento aberto", crm.lista.filter(function (c) { return Number(c.orcamentos_abertos) > 0; }).length]);
        ops.push(["pend", "💰 Pagamento em aberto", crm.lista.filter(function (c) { return pagInfo(c).falta > 0.004; }).length]);
        ops.push(["sumidos", "⏰ Sumidos +90 dias", crm.lista.filter(sumido).length]);
        if (!ops.some(function (o) { return o[0] === crm.filtro; })) crm.filtro = "todos";
        el.innerHTML = ops.map(function (o) {
            return '<button type="button" class="crm-chip" data-crm-filtro="' + esc(o[0]) + '" aria-pressed="' + (o[0] === crm.filtro) + '">' + esc(o[1]) + '<small>' + o[2] + '</small></button>';
        }).join("");
    }
    function ultimaCompra(c) {
        if (!c.ultima) return '<span class="crm-sub">Ainda não comprou</span>';
        var d = diasDesde(c.ultima);
        if (d != null && d > 90) return '<span class="crm-ult sumido">' + haDias(d) + '</span>';
        var site = Number(c.site) || 0, loja = Number(c.loja) || 0;
        var onde = site && !loja ? " no site" : loja && !site ? " no PDV" : "";
        return '<span class="crm-ult">' + dataBR(c.ultima) + '</span>' + (onde ? '<span class="crm-sub">' + onde + '</span>' : '');
    }
    // ---------- situação de pagamento (vem das vendas do PDV) ----------
    var pagCache = { chave: null, porFone: {}, porNome: {} };
    function fimFone(t) { var d = digitos(t); if (d.length >= 12 && d.slice(0, 2) === "55") d = d.slice(2); return d.length >= 8 ? d.slice(-8) : ""; }
    function pagIndice() {
        var vendas = (pdv().vendas && pdv().vendas()) || [];
        var chave = vendas.length + ":" + vendas.reduce(function (a, s) { return a + (Number(s.amountPaid) || 0) + (Number(s.total) || 0); }, 0);
        if (pagCache.chave === chave) return pagCache;
        var pf = {}, pn = {};
        vendas.forEach(function (s) {
            if (/cancel/i.test(String(s.orderStatus || ""))) return;
            var total = Number(s.total) || 0, pago = s.amountPaid !== undefined && s.amountPaid !== null ? Number(s.amountPaid) || 0 : total;
            var r = { total: total, pago: Math.min(pago, total), falta: Math.max(0, Math.round((total - pago) * 100) / 100) };
            var k = fimFone(s.customerPhone), n = norm(s.customerName).trim();
            var alvo = k ? (pf[k] = pf[k] || []) : n ? (pn[n] = pn[n] || []) : null;
            if (alvo) alvo.push(r);
        });
        pagCache = { chave: chave, porFone: pf, porNome: pn };
        return pagCache;
    }
    function pagInfo(c) {
        var ix = pagIndice(), k = fimFone(c.whatsapp), n = norm(c.nome).trim();
        var l = (k && ix.porFone[k] || []).concat(n && ix.porNome[n] || []);
        var info = { pedidos: l.length, falta: 0, abertos: 0, comSinal: 0 };
        l.forEach(function (r) { if (r.falta > 0.004) { info.falta += r.falta; info.abertos++; if (r.pago > 0.004) info.comSinal++; } });
        info.falta = Math.round(info.falta * 100) / 100;
        return info;
    }
    function seloPag(c) {
        var p = pagInfo(c);
        if (!p.pedidos) return '';
        var cor, txt, tit;
        if (p.falta <= 0.004) { cor = "background: #dcfce7; color: #166534; border-color: #86efac;"; txt = "✅ Pago"; tit = "Todos os pedidos estão pagos"; }
        else if (p.comSinal) { cor = "background: #fef3c7; color: #92400e; border-color: #fcd34d;"; txt = "🟡 Sinal · falta " + dinheiro(p.falta); tit = p.abertos + (p.abertos === 1 ? " pedido com sinal" : " pedidos em aberto (com sinal)"); }
        else { cor = "background: #fee2e2; color: #991b1b; border-color: #fca5a5;"; txt = "🔴 Pendente · " + dinheiro(p.falta); tit = p.abertos + (p.abertos === 1 ? " pedido sem pagamento" : " pedidos sem pagamento"); }
        return '<br><span class="crm-pag" title="' + esc(tit) + '" style="display: inline-block; margin-top: 3px; padding: 1px 8px; border: 1px solid; border-radius: 999px; font-size: 11px; font-weight: 800; white-space: nowrap; ' + cor + '">' + esc(txt) + '</span>';
    }
    function desenharLinhas() {
        var el = document.getElementById("crm-linhas"); if (!el) return;
        if (crm.carregando) { el.innerHTML = '<div class="crm-carregando" role="status">Carregando clientes…</div>'; return; }
        if (crm.erro === "login") { el.innerHTML = '<div style="padding: 12px;">' + caixaErro(semLogin(), "login") + '</div>'; return; }
        if (crm.erro) { el.innerHTML = '<div style="padding: 12px;">' + caixaErro(crm.erro) + '</div>'; return; }
        var ls = filtrar();
        if (!crm.lista.length) { el.innerHTML = '<div class="crm-vazio">Ainda não há clientes cadastrados. Toque em <b>➕ Cadastrar cliente</b> ou aguarde o cliente criar a conta no site.</div>'; return; }
        if (!ls.length) { el.innerHTML = '<div class="crm-vazio">Nenhum cliente encontrado com essa busca ou filtro.</div>'; return; }
        el.innerHTML = ls.map(function (c) {
            return '<div class="crm-linha" data-crm-abrir="' + esc(c.id) + '">' +
                '<div class="c-nome"><button type="button" class="crm-nome" data-crm-abrir="' + esc(c.id) + '">' + esc(c.nome || "Sem nome") + '</button>' +
                    '<div class="crm-sub">' + (c.whatsapp ? esc(fone(c.whatsapp)) : "sem WhatsApp") + '</div></div>' +
                '<div class="c-etq">' + chipsEtq(c) + '</div>' +
                '<div class="c-ult"><span class="crm-rot">Última compra</span>' + ultimaCompra(c) + '</div>' +
                '<div class="c-gasto"><span class="crm-rot">Total gasto</span><span class="crm-gasto">' + dinheiro(c.gasto) + '</span>' + seloPag(c) + '</div>' +
                '<div class="c-wa">' + (waLink(c.whatsapp) ? botaoWa(c.whatsapp, mensagem("", c.nome), "WhatsApp", c.nome, true) : '') + '</div>' +
            '</div>';
        }).join("");
    }
    function desenharHoje() {
        var el = document.getElementById("crm-hoje-lista"), q = document.getElementById("crm-hoje-qtd"); if (!el) return;
        q.textContent = "";
        if (crm.carregando) { el.innerHTML = '<div class="crm-carregando" role="status">Carregando…</div>'; return; }
        if (crm.erro === "login") { el.innerHTML = '<div class="crm-vazio">Entre na nuvem para ver quem chamar hoje.</div>'; return; }
        if (crm.erroHoje) { el.innerHTML = '<div style="padding: 12px;">' + caixaErro(crm.erroHoje) + '</div>'; return; }
        if (!crm.hoje.length) { el.innerHTML = '<div class="crm-vazio">🌤️ Tudo em dia! Ninguém para chamar hoje.<br>Aniversários, lembretes, orçamentos parados e clientes sumidos aparecem aqui.</div>'; return; }
        q.textContent = crm.hoje.length + (crm.hoje.length === 1 ? " contato" : " contatos");
        el.innerHTML = crm.hoje.map(function (h) {
            var tipo = TIPOS_HOJE[h.tipo] ? h.tipo : "lembrete";
            var quando = h.quando ? dataBR(h.quando) : "";
            return '<div class="crm-hoje-item">' +
                '<span class="crm-tipo t-' + tipo + '">' + TIPOS_HOJE[tipo] + '</span>' +
                (h.cliente_id ? '<button type="button" class="crm-nome" data-crm-abrir="' + esc(h.cliente_id) + '">' + esc(h.nome || "Cliente") + '</button>' : '<strong>' + esc(h.nome || "Cliente") + '</strong>') +
                (h.titulo ? '<p>' + esc(h.titulo) + '</p>' : '') +
                '<div class="crm-hoje-pe"><span class="crm-sub">' + esc(quando) + '</span>' + botaoWa(h.whatsapp, mensagem(tipo, h.nome, tipo === "orcamento" ? h.titulo : ""), "Chamar", h.nome, true) + '</div>' +
            '</div>';
        }).join("");
    }

    // ---------- TELA 2: ficha ----------
    function abrirFicha(id) {
        crm.vista = "ficha"; crm.novoOrc = false;
        window.scrollTo({ top: 0, behavior: "smooth" });
        carregarFicha(id);
    }
    function voltar() {
        crm.vista = "lista"; crm.ficha = null; crm.fichaId = null;
        raiz().innerHTML = "";
        desenharLista();
        if (crm.listaVelha) carregarLista();
        window.scrollTo({ top: 0, behavior: "smooth" });
    }
    function secao(titulo, corpo, larga, extra) {
        return '<section class="card crm-sec' + (larga ? " larga" : "") + '"><div class="card-header"><strong>' + titulo + '</strong>' + (extra || "") + '</div><div class="card-body">' + corpo + '</div></section>';
    }
    function desenharFicha() {
        var el = raiz(); if (!el) return;
        var topo = '<button type="button" class="crm-voltar" data-crm-acao="voltar">← Voltar para Clientes</button>';
        if (crm.fichaCarregando) { el.innerHTML = '<div class="crm">' + topo + '<div class="card"><div class="crm-carregando" role="status">Abrindo a ficha…</div></div></div>'; return; }
        if (!crm.ficha) { el.innerHTML = '<div class="crm">' + topo + caixaErro(crm.fichaErro || "Não consegui abrir a ficha.", db() ? "ficha" : "login") + '</div>'; return; }
        var f = crm.ficha, base = crm.lista.filter(function (c) { return c.id === f.id; })[0];
        var compras = (Array.isArray(f.compras) ? f.compras.slice() : []).sort(function (a, b) { return (paraData(b.data) || 0) - (paraData(a.data) || 0); });
        var pedidos = base ? Number(base.compras) || 0 : compras.length;
        var gasto = base ? Number(base.gasto) || 0 : compras.reduce(function (a, c) { return a + (Number(c.total) || 0); }, 0);
        var end = enderecoTxt(f.endereco), aniv = paraData(f.aniversario);
        var contato = [];
        if (f.whatsapp) contato.push("📱 " + esc(fone(f.whatsapp)));
        if (f.email) contato.push("✉️ " + esc(f.email));
        if (end) contato.push("📍 " + esc(end));
        if (aniv) contato.push("🎂 " + pad(aniv.getDate()) + "/" + pad(aniv.getMonth() + 1));

        var h = '<div class="crm" id="crm-ficha">' + topo +
            '<div class="card"><div class="crm-perfil">' +
                '<div class="crm-ini" aria-hidden="true">' + esc(iniciais(f.nome)) + '</div>' +
                '<div class="crm-perfil-txt"><h2>' + esc(f.nome || "Cliente") + '</h2><div>' + chipsEtq(f, true) + '</div>' +
                    (contato.length ? '<div class="crm-sub">' + contato.join(" · ") + '</div>' : '') +
                    (crm.fichaErro ? '<div class="crm-msg erro" role="alert">' + esc(crm.fichaErro) + '</div>' : '') + '</div>' +
                '<div class="crm-acoes">' +
                    '<button type="button" class="btn btn-outline" data-crm-acao="editar">✏️ Editar</button>' +
                    '<button type="button" class="btn btn-primary" data-crm-acao="nova-venda">🛒 Nova venda</button>' +
                    botaoWa(f.whatsapp, mensagem("", f.nome), "Chamar no WhatsApp", f.nome) +
                '</div>' +
            '</div></div>' +
            '<div class="crm-nums">' +
                '<div class="crm-num destaque"><span>Total gasto</span><b>' + dinheiro(gasto) + '</b></div>' +
                '<div class="crm-num"><span>Pedidos</span><b>' + pedidos + '</b></div>' +
                '<div class="crm-num"><span>Ticket médio</span><b>' + (pedidos ? dinheiro(gasto / pedidos) : "—") + '</b></div>' +
                '<div class="crm-num"><span>Cliente desde</span><b>' + dataBR(f.desde) + '</b></div>' +
            '</div>' +
            '<div class="crm-secoes">' +
                secao("🧾 Histórico de compras", historico(compras), true) +
                secao("📝 Orçamentos", orcamentos(f), false, '<button type="button" class="btn btn-outline btn-sm" data-crm-acao="novo-orc" aria-expanded="' + crm.novoOrc + '">+ Novo orçamento</button>') +
                secao("🗒️ Anotações", anotacoes(f)) +
                secao("⏰ Lembretes", lembretes(f)) +
                secao("📅 Datas que trazem venda", datas(f)) +
            '</div>' +
            '<button type="button" class="crm-voltar" data-crm-acao="voltar">← Voltar para Clientes</button>' +
        '</div>';
        el.innerHTML = h;
    }
    function historico(compras) {
        if (!compras.length) return '<div class="crm-vazio">Nenhuma compra registrada ainda.</div>';
        return '<div class="table-responsive"><table class="crm-hist"><thead><tr><th scope="col">Data</th><th scope="col" class="col-cod">Código</th><th scope="col">Origem</th><th scope="col">Status</th><th scope="col" class="valor">Valor</th></tr></thead><tbody>' +
            compras.map(function (c) {
                return '<tr><td>' + dataBR(c.data) + '</td><td class="col-cod">' + esc(c.codigo || "—") + '</td><td>' + (c.origem === "site" ? "🌐 Site" : "🏪 PDV") + '</td><td>' + esc(c.status || "—") + '</td><td class="valor"><b>' + dinheiro(c.total) + '</b></td></tr>';
            }).join("") + '</tbody></table></div>';
    }
    function anotacoes(f) {
        var ls = (Array.isArray(f.anotacoes) ? f.anotacoes.slice() : []).sort(function (a, b) { return (paraData(b.criado_em) || 0) - (paraData(a.criado_em) || 0); });
        return '<div class="crm-itens">' + (ls.length ? ls.map(function (a) {
            var d = paraData(a.criado_em);
            return '<div class="crm-item"><div style="white-space: pre-wrap; overflow-wrap: anywhere;">' + esc(a.texto) + '</div><div class="crm-item-lin"><span class="crm-sub">' + (d ? dataBR(a.criado_em) + " " + pad(d.getHours()) + ":" + pad(d.getMinutes()) : "") + (a.autor ? " · " + esc(a.autor) : "") + '</span>' +
                '<button type="button" class="btn btn-outline btn-sm" data-crm-apagar="crm_anotacoes" data-id="' + esc(a.id) + '" aria-label="Apagar anotação">🗑️</button></div></div>';
        }).join("") : '<div class="crm-sub">Nenhuma anotação ainda.</div>') + '</div>' +
            '<form class="crm-form" data-crm-form="anotacao"><label>Nova anotação<textarea name="texto" maxlength="2000" required placeholder="Ex.: prefere arte em tons pastel; paga no Pix"></textarea></label>' +
            '<div><button type="submit" class="btn btn-primary btn-sm">Salvar anotação</button></div><div class="crm-msg" role="status"></div></form>';
    }
    function orcamentos(f) {
        var ls = (Array.isArray(f.orcamentos) ? f.orcamentos.slice() : []).sort(function (a, b) {
            return ((a.status === "aberto") ? 0 : 1) - ((b.status === "aberto") ? 0 : 1) || (paraData(b.enviado_em) || 0) - (paraData(a.enviado_em) || 0);
        });
        var form = crm.novoOrc ? '<form class="crm-form" data-crm-form="orcamento" style="border-top: none; padding-top: 0;">' +
            '<label>Descrição<input type="text" name="descricao" maxlength="300" required placeholder="Ex.: 50 canecas para formatura"></label>' +
            '<div class="crm-form-lin"><label>Valor (R$)<input type="text" name="valor" inputmode="decimal" required placeholder="0,00"></label>' +
            '<label>Enviado em<input type="date" name="enviado_em" required value="' + hojeISO() + '"></label></div>' +
            '<div style="display: flex; gap: 6px;"><button type="submit" class="btn btn-primary btn-sm">Salvar orçamento</button><button type="button" class="btn btn-outline btn-sm" data-crm-acao="novo-orc">Cancelar</button></div><div class="crm-msg" role="status"></div></form>' : '';
        var nomes = { aberto: "Em aberto", fechado: "Virou venda", perdido: "Perdido" };
        return form + '<div class="crm-itens">' + (ls.length ? ls.map(function (o) {
            var aberto = o.status === "aberto", dias = diasDesde(o.enviado_em);
            return '<div class="crm-item"><div class="crm-item-lin"><b style="overflow-wrap: anywhere;">' + esc(o.descricao) + '</b><b>' + dinheiro(o.valor) + '</b></div>' +
                '<div class="crm-item-lin"><span class="crm-sub">Enviado ' + (dias == null ? "—" : haDias(dias) + " (" + dataBR(o.enviado_em) + ")") + '</span><span class="crm-st ' + esc(o.status) + '">' + (nomes[o.status] || esc(o.status)) + '</span></div>' +
                (aberto ? '<div style="display: flex; gap: 6px; flex-wrap: wrap;">' + botaoWa(f.whatsapp, mensagem("orcamento", f.nome, o.descricao), "Retomar no WhatsApp", f.nome, true) +
                    '<button type="button" class="btn btn-outline btn-sm" data-crm-orc="fechado" data-id="' + esc(o.id) + '">✅ Virou venda</button>' +
                    '<button type="button" class="btn btn-outline btn-sm" data-crm-orc="perdido" data-id="' + esc(o.id) + '">✖ Perdido</button></div>' : '') +
            '</div>';
        }).join("") : (crm.novoOrc ? '' : '<div class="crm-sub">Nenhum orçamento registrado.</div>')) + '</div>';
    }
    function datas(f) {
        var ls = (Array.isArray(f.datas) ? f.datas.slice() : []).sort(function (a, b) { return (a.mes - b.mes) || ((a.dia || 0) - (b.dia || 0)); });
        var opMes = MESES_LONGOS.map(function (m, i) { return '<option value="' + (i + 1) + '">' + m.charAt(0).toUpperCase() + m.slice(1) + '</option>'; }).join("");
        return '<div class="crm-itens">' + (ls.length ? ls.map(function (d) {
            return '<div class="crm-item"><div class="crm-item-lin"><span><b>' + esc(d.nome) + '</b> <span class="crm-sub">' + esc(nomeMes(d.dia, d.mes)) + '</span></span>' +
                '<button type="button" class="btn btn-outline btn-sm" data-crm-apagar="crm_datas" data-id="' + esc(d.id) + '" aria-label="Remover data ' + esc(d.nome) + '">Remover</button></div></div>';
        }).join("") : '<div class="crm-sub">Nenhuma data cadastrada. Ex.: Formatura 18/12, Volta às aulas em fevereiro.</div>') + '</div>' +
            '<form class="crm-form" data-crm-form="data"><label>Nome da data<input type="text" name="nome" maxlength="120" required placeholder="Ex.: Formatura"></label>' +
            '<div class="crm-form-lin"><label>Dia (opcional)<input type="number" name="dia" min="1" max="31" inputmode="numeric" placeholder="—"></label>' +
            '<label>Mês<select name="mes" required><option value="">Escolha…</option>' + opMes + '</select></label></div>' +
            '<div><button type="submit" class="btn btn-primary btn-sm">Adicionar data</button></div><div class="crm-msg" role="status"></div></form>';
    }
    function lembretes(f) {
        var ls = (Array.isArray(f.lembretes) ? f.lembretes.slice() : []).sort(function (a, b) { return (a.feito ? 1 : 0) - (b.feito ? 1 : 0) || (paraData(a.quando) || 0) - (paraData(b.quando) || 0); });
        return '<div class="crm-itens">' + (ls.length ? ls.map(function (l) {
            var d = diasDesde(l.quando), atrasado = !l.feito && d != null && d > 0;
            return '<div class="crm-item' + (l.feito ? " feito" : "") + '"><label style="display: flex; gap: 8px; align-items: flex-start; font-size: 13px; color: var(--text); font-weight: 600; cursor: pointer;">' +
                '<input type="checkbox" data-crm-lembrete="' + esc(l.id) + '"' + (l.feito ? " checked" : "") + ' style="width: 18px; height: 18px; min-height: 0; margin-top: 1px; flex: none;">' +
                '<span><span class="crm-item-txt" style="overflow-wrap: anywhere;">' + esc(l.texto) + '</span><br><span class="crm-sub" style="' + (atrasado ? "color: #ea580c; font-weight: 800;" : "") + '">' + dataBR(l.quando) + (atrasado ? " · atrasado" : d === 0 && !l.feito ? " · hoje" : "") + (l.feito ? " · feito" : "") + '</span></span></label></div>';
        }).join("") : '<div class="crm-sub">Nenhum lembrete.</div>') + '</div>' +
            '<form class="crm-form" data-crm-form="lembrete"><div class="crm-form-lin"><label>Data<input type="date" name="quando" required value="' + hojeISO() + '"></label></div>' +
            '<label>O que lembrar<input type="text" name="texto" maxlength="300" required placeholder="Ex.: Mandar fotos das canecas prontas"></label>' +
            '<div><button type="submit" class="btn btn-primary btn-sm">Criar lembrete</button></div><div class="crm-msg" role="status"></div></form>';
    }

    // ---------- ações da ficha ----------
    function numero(v) {
        var s = String(v || "").replace(/[R$\s]/g, "");
        if (s.indexOf(",") > -1) s = s.replace(/\./g, "").replace(",", ".");
        var n = Number(s); return isFinite(n) ? n : NaN;
    }
    async function enviarForm(form) {
        var tipo = form.getAttribute("data-crm-form"), msg = form.querySelector(".crm-msg"), bt = form.querySelector('button[type="submit"]');
        var cli = db(), f = crm.ficha;
        function erro(t) { msg.className = "crm-msg erro"; msg.textContent = t; }
        if (!cli || !f) { erro(semLogin()); return; }
        var v = function (n) { var el = form.elements[n]; return el ? String(el.value || "").trim() : ""; };
        var tabela, dados;
        if (tipo === "anotacao") {
            if (!v("texto")) { erro("Escreva a anotação."); return; }
            tabela = "crm_anotacoes"; dados = { cliente_id: f.id, texto: v("texto") };
        } else if (tipo === "orcamento") {
            var valor = numero(v("valor"));
            if (!v("descricao")) { erro("Descreva o orçamento."); return; }
            if (isNaN(valor) || valor < 0) { erro("Informe um valor válido, ex.: 150,00."); return; }
            if (!v("enviado_em")) { erro("Informe a data de envio."); return; }
            tabela = "crm_orcamentos"; dados = { cliente_id: f.id, descricao: v("descricao"), valor: Math.round(valor * 100) / 100, enviado_em: v("enviado_em"), status: "aberto" };
        } else if (tipo === "data") {
            var mes = Number(v("mes")), dia = v("dia") ? Number(v("dia")) : null;
            if (!v("nome")) { erro("Dê um nome para a data."); return; }
            if (!(mes >= 1 && mes <= 12)) { erro("Escolha o mês."); return; }
            if (dia != null && !(dia >= 1 && dia <= 31)) { erro("O dia precisa estar entre 1 e 31."); return; }
            tabela = "crm_datas"; dados = { cliente_id: f.id, nome: v("nome"), dia: dia, mes: mes };
        } else if (tipo === "lembrete") {
            if (!v("quando")) { erro("Escolha a data do lembrete."); return; }
            if (!v("texto")) { erro("Escreva o lembrete."); return; }
            tabela = "crm_lembretes"; dados = { cliente_id: f.id, quando: v("quando"), texto: v("texto"), feito: false };
        } else return;
        bt.disabled = true; msg.className = "crm-msg"; msg.textContent = "Salvando…";
        var r;
        try { r = await cli.from(tabela).insert(dados); } catch (e) { r = { error: e }; }
        if (r.error) { bt.disabled = false; erro(msgErro(r.error, "Não consegui salvar agora. Tente de novo.")); return; }
        if (tipo === "orcamento") { crm.novoOrc = false; crm.listaVelha = true; }
        if (tipo === "lembrete" || tipo === "data") crm.listaVelha = true;
        toast({ anotacao: "Anotação salva", orcamento: "Orçamento registrado", data: "Data adicionada", lembrete: "Lembrete criado" }[tipo]);
        await carregarFicha(f.id, true);
    }
    async function atualizar(tabela, id, dados, ok, botao) {
        var cli = db(); if (!cli || !crm.ficha) { toast("Entre na nuvem primeiro"); return; }
        if (botao) botao.disabled = true;
        var r;
        try { r = await cli.from(tabela).update(dados).eq("id", id); } catch (e) { r = { error: e }; }
        if (r.error) { if (botao) botao.disabled = false; toast(msgErro(r.error, "Não consegui salvar agora")); await carregarFicha(crm.ficha.id, true); return; }
        crm.listaVelha = true; toast(ok); await carregarFicha(crm.ficha.id, true);
    }
    async function apagar(tabela, id, botao) {
        var cli = db(); if (!cli || !crm.ficha) { toast("Entre na nuvem primeiro"); return; }
        if (!confirm(tabela === "crm_datas" ? "Remover esta data?" : "Apagar esta anotação?")) return;
        botao.disabled = true;
        var r;
        try { r = await cli.from(tabela).delete().eq("id", id); } catch (e) { r = { error: e }; }
        if (r.error) { botao.disabled = false; toast(msgErro(r.error, "Não consegui remover agora")); return; }
        crm.listaVelha = true; toast("Removido"); await carregarFicha(crm.ficha.id, true);
    }

    // ---------- modal Editar ----------
    function modal() {
        var m = document.getElementById("crm-modal");
        if (m) return m;
        m = document.createElement("div");
        m.id = "crm-modal"; m.className = "modal-backdrop crm-modal no-print";
        m.innerHTML = '<div class="modal-window" role="dialog" aria-modal="true" aria-labelledby="crm-modal-tit">' +
            '<div class="crm-modal-topo"><strong id="crm-modal-tit" style="font-size: 16px;">✏️ Editar cliente</strong><button type="button" class="btn btn-outline" data-crm-acao="fechar-modal" aria-label="Fechar" style="padding: 4px 10px;">✕</button></div>' +
            '<form id="crm-editar" style="display: grid; gap: 12px;">' +
                '<label for="crm-e-etq">Etiquetas (separadas por vírgula)<input type="text" id="crm-e-etq" maxlength="400" placeholder="Ex.: formatura, revenda, VIP" autocomplete="off"></label>' +
                '<label for="crm-e-aniv">Aniversário<input type="date" id="crm-e-aniv"></label>' +
                '<fieldset class="crm-tipos"><legend>Tipo</legend>' +
                    '<label><input type="radio" name="crm-e-tipo" value="pessoa"> 👤 Pessoa</label>' +
                    '<label><input type="radio" name="crm-e-tipo" value="empresa"> 🏢 Empresa</label></fieldset>' +
                '<div id="crm-e-msg" class="crm-msg" role="status"></div>' +
                '<div style="display: flex; gap: 8px; flex-wrap: wrap;"><button type="submit" class="btn btn-primary" id="crm-e-salvar">Salvar</button><button type="button" class="btn btn-outline" data-crm-acao="fechar-modal">Cancelar</button></div>' +
                '<div style="border-top: 1px solid var(--border); padding-top: 10px; font-size: 12.5px; color: var(--muted);">Nome e WhatsApp são alterados no cadastro: <button type="button" class="btn btn-outline btn-sm" data-crm-acao="editar-cadastro" style="margin-top: 6px;">Alterar nome ou WhatsApp</button></div>' +
            '</form></div>';
        document.body.appendChild(m);
        return m;
    }
    function abrirEditar() {
        var f = crm.ficha; if (!f) return;
        var m = modal();
        document.getElementById("crm-e-etq").value = etiquetas(f).join(", ");
        document.getElementById("crm-e-aniv").value = f.aniversario ? String(f.aniversario).slice(0, 10) : "";
        var tipo = f.tipo === "empresa" ? "empresa" : "pessoa";
        m.querySelectorAll('input[name="crm-e-tipo"]').forEach(function (r) { r.checked = r.value === tipo; });
        var msg = document.getElementById("crm-e-msg"); msg.textContent = ""; msg.className = "crm-msg";
        document.getElementById("crm-e-salvar").disabled = false;
        m.classList.add("open");
        setTimeout(function () { document.getElementById("crm-e-etq").focus(); }, 30);
    }
    function fecharModal() { var m = document.getElementById("crm-modal"); if (m) m.classList.remove("open"); }
    async function salvarEditar() {
        var f = crm.ficha, cli = db(), msg = document.getElementById("crm-e-msg"), bt = document.getElementById("crm-e-salvar");
        if (!f || !cli) { msg.className = "crm-msg erro"; msg.textContent = semLogin(); return; }
        var vistos = {}, etq = document.getElementById("crm-e-etq").value.split(",").map(function (s) { return s.trim().replace(/\s+/g, " "); })
            .filter(function (s) { var k = norm(s); if (!s || vistos[k]) return false; vistos[k] = 1; return true; });
        var aniv = document.getElementById("crm-e-aniv").value || null;
        var sel = document.querySelector('input[name="crm-e-tipo"]:checked'), tipo = sel ? sel.value : "pessoa";
        bt.disabled = true; msg.className = "crm-msg"; msg.textContent = "Salvando…";
        var r;
        try { r = await cli.rpc("crm_cliente_atualizar", { p_id: f.id, p_etiquetas: etq, p_aniversario: aniv, p_tipo: tipo }); } catch (e) { r = { error: e }; }
        if (r.error) { bt.disabled = false; msg.className = "crm-msg erro"; msg.textContent = msgErro(r.error, "Não consegui salvar agora. Tente de novo."); return; }
        fecharModal(); toast("Cliente atualizado");
        crm.listaVelha = true;
        crm.lista.forEach(function (c) { if (c.id === f.id) { c.etiquetas = etq; c.aniversario = aniv; c.tipo = tipo; } });
        await carregarFicha(f.id, true);
    }

    // ---------- eventos ----------
    document.addEventListener("click", function (e) {
        var t = e.target; if (!t.closest) return;
        if (!t.closest("#crm-raiz") && !t.closest("#crm-modal")) return;
        if (t.closest("a[href]")) return;
        var a = t.closest("[data-crm-acao]");
        if (a) {
            var acao = a.getAttribute("data-crm-acao");
            if (acao === "recarregar") carregarLista();
            else if (acao === "recarregar-ficha" && crm.fichaId) carregarFicha(crm.fichaId);
            else if (acao === "voltar") voltar();
            else if (acao === "novo-cliente") { if (pdv().cadastro) pdv().cadastro(null); }
            else if (acao === "editar") abrirEditar();
            else if (acao === "fechar-modal") fecharModal();
            else if (acao === "editar-cadastro") { fecharModal(); if (pdv().cadastro && crm.ficha) pdv().cadastro(crm.ficha); }
            else if (acao === "nova-venda") { if (crm.ficha && pdv().novaVenda) pdv().novaVenda(crm.ficha.nome, crm.ficha.whatsapp); }
            else if (acao === "novo-orc") {
                crm.novoOrc = !crm.novoOrc; desenharFicha();
                if (crm.novoOrc) { var i = document.querySelector('[data-crm-form="orcamento"] input[name="descricao"]'); if (i) i.focus(); }
            }
            return;
        }
        var fl = t.closest("[data-crm-filtro]");
        if (fl) { crm.filtro = fl.getAttribute("data-crm-filtro"); desenharChips(); desenharLinhas(); return; }
        var o = t.closest("[data-crm-orc]");
        if (o) { var st = o.getAttribute("data-crm-orc"); atualizar("crm_orcamentos", o.getAttribute("data-id"), { status: st, atualizado_em: new Date().toISOString() }, st === "fechado" ? "Orçamento virou venda 🎉" : "Orçamento marcado como perdido", o); return; }
        var ap = t.closest("[data-crm-apagar]");
        if (ap) { apagar(ap.getAttribute("data-crm-apagar"), ap.getAttribute("data-id"), ap); return; }
        if (t.closest("input, label, button:not([data-crm-abrir]), select, textarea")) return;
        var ab = t.closest("[data-crm-abrir]");
        if (ab) abrirFicha(ab.getAttribute("data-crm-abrir"));
    });
    document.addEventListener("change", function (e) {
        var c = e.target.closest && e.target.closest("[data-crm-lembrete]");
        if (c) atualizar("crm_lembretes", c.getAttribute("data-crm-lembrete"), { feito: c.checked }, c.checked ? "Lembrete feito ✅" : "Lembrete reaberto", c);
    });
    document.addEventListener("input", function (e) {
        if (e.target.id === "crm-busca") { crm.busca = e.target.value.trim(); desenharLinhas(); }
    });
    document.addEventListener("submit", function (e) {
        if (e.target.id === "crm-editar") { e.preventDefault(); salvarEditar(); return; }
        if (e.target.closest && e.target.closest("#crm-raiz") && e.target.hasAttribute("data-crm-form")) { e.preventDefault(); enviarForm(e.target); }
    });
    document.addEventListener("keydown", function (e) {
        var m = document.getElementById("crm-modal");
        if (e.key === "Escape" && m && m.classList.contains("open")) fecharModal();
    });

    // ---------- chamadas pelo PDV ----------
    API.abrir = function () {
        crm.vista = "lista"; crm.ficha = null; crm.fichaId = null;
        var el = raiz(); if (el) el.innerHTML = "";
        desenharLista(); carregarLista();
    };
    API.aoMudarCadastro = function () {
        crm.listaVelha = true;
        var painel = document.getElementById("panel-crm");
        if (!painel || !painel.classList.contains("active")) return;
        if (crm.vista === "ficha" && crm.fichaId) { carregarLista(); carregarFicha(crm.fichaId, true); }
        else carregarLista();
    };
})();
