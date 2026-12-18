/* Sublimarte PDV — Marketplaces (Mercado Livre agora, Shopee depois)
   Usa a conexão com a nuvem (Supabase) e a sessão de administrador que o index.html já criou,
   através de window.SublimarteMKT.pdv. Fala só com a função "mercadolivre" do Supabase:
   os tokens da conta ficam no servidor e nunca passam por aqui. */
(function () {
    "use strict";
    var API = window.SublimarteMKT = window.SublimarteMKT || {};
    var mk = {
        carregando: false, erro: "", status: null, busca: "", sel: null,
        form: { preco: "", qtd: "", tipo: "classico" }, cat: null, catCarregando: false, attrs: {},
        enviando: false, msg: "", msgErro: false
    };

    // ---------- utilidades ----------
    function pdv() { return API.pdv || {}; }
    function db() { return pdv().cliente ? pdv().cliente() : null; }
    function toast(m) { if (pdv().toast) pdv().toast(m); }
    function produtos() { return pdv().produtos ? pdv().produtos() || [] : []; }
    function raiz() { return document.getElementById("mkt-raiz"); }
    function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
    function norm(s) { return String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, ""); }
    var fmtBRL = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
    function dinheiro(v) { return fmtBRL.format(Number(v) || 0); }
    function foto(p) { var s = (p && p.site) || {}; return s.img || (Array.isArray(s.fotos) && s.fotos[0]) || ""; }
    function anuncioDe(id) {
        var l = (mk.status && mk.status.anuncios) || [];
        for (var i = 0; i < l.length; i++) if (String(l[i].produto_id) === String(id)) return l[i];
        return null;
    }
    var STATUS = {
        active: ["Ativo", "ok"], paused: ["Pausado", "neutro"], under_review: ["Em revisão", "alerta"],
        closed: ["Encerrado", "neutro"], enviando: ["Enviando…", "alerta"], erro: ["Erro", "erro"]
    };
    function pill(st) { var s = STATUS[st] || [st || "—", "neutro"]; return '<span class="mkt-pill mkt-' + s[1] + '">' + esc(s[0]) + "</span>"; }

    async function chamar(corpo) {
        var c = db();
        if (!c) throw new Error("Entre na nuvem (aba 🌐 Multi-Dispositivo) para usar os marketplaces.");
        var r = await c.functions.invoke("mercadolivre", { body: corpo });
        if (r.error) {
            var j = null;
            try { j = r.error.context && r.error.context.json ? await r.error.context.json() : null; } catch (e) {}
            throw new Error((j && j.erro) || "Sem conexão com o servidor agora.");
        }
        if (r.data && r.data.erro) throw new Error(r.data.erro);
        return r.data;
    }

    // ---------- dados ----------
    async function carregar() {
        mk.carregando = true; mk.erro = ""; desenhar();
        try { mk.status = await chamar({ acao: "status" }); }
        catch (e) { mk.erro = e.message; mk.status = null; }
        mk.carregando = false; desenhar();
    }
    async function conectar(b) {
        b.disabled = true;
        try { var r = await chamar({ acao: "conectar" }); location.href = r.url; }
        catch (e) { toast(e.message); b.disabled = false; }
    }
    async function desconectar(b) {
        if (!confirmarNaTela(b, "Desconectar a conta?")) return;
        try { await chamar({ acao: "desconectar" }); toast("Conta desconectada"); carregar(); }
        catch (e) { toast(e.message); }
    }
    // confirmação em dois toques, sem caixa de diálogo do navegador
    function confirmarNaTela(b, texto) {
        if (b.getAttribute("data-confirmar") === "1") return true;
        b.setAttribute("data-confirmar", "1"); var antes = b.textContent; b.textContent = texto + " Toque de novo";
        setTimeout(function () { b.removeAttribute("data-confirmar"); b.textContent = antes; }, 4000);
        return false;
    }
    function escolher(id) {
        var p = produtos().find(function (x) { return String(x.id) === String(id); });
        if (!p) return;
        mk.sel = p; mk.cat = null; mk.attrs = {}; mk.msg = "";
        mk.form = { preco: p.price != null ? String(p.price) : "", qtd: p.stock != null && p.stock !== "" ? String(p.stock) : "1", tipo: "classico" };
        desenhar(); buscarCategoria();
    }
    async function buscarCategoria(catId) {
        if (!mk.sel) return;
        mk.catCarregando = true; desenhar();
        try { mk.cat = await chamar({ acao: "categoria", titulo: mk.sel.name, categoria_id: catId || undefined }); mk.attrs = {}; }
        catch (e) { mk.cat = { erro: e.message }; }
        mk.catCarregando = false; desenhar();
    }
    async function publicar() {
        if (!mk.sel || mk.enviando) return;
        var faltando = ((mk.cat && mk.cat.obrigatorios) || []).filter(function (a) { return a.id !== "ITEM_CONDITION" && a.id !== "SELLER_SKU" && !String(mk.attrs[a.id] || "").trim(); });
        if (!mk.cat || !mk.cat.categoria_id) { mk.msg = "Escolha a categoria antes de publicar."; mk.msgErro = true; return desenhar(); }
        if (faltando.length) { mk.msg = "Preencha: " + faltando.map(function (a) { return a.nome; }).join(", "); mk.msgErro = true; return desenhar(); }
        var atributos = Object.keys(mk.attrs).filter(function (k) { return String(mk.attrs[k] || "").trim(); }).map(function (k) {
            var def = (mk.cat.obrigatorios || []).find(function (a) { return a.id === k; });
            var v = mk.attrs[k];
            var opc = def && (def.valores || []).find(function (o) { return o.id === v; });
            return opc ? { id: k, value_id: v } : { id: k, value_name: v };
        });
        mk.enviando = true; mk.msg = ""; desenhar();
        try {
            var r = await chamar({ acao: "publicar", produto_id: mk.sel.id, preco: Number(String(mk.form.preco).replace(",", ".")), quantidade: Number(mk.form.qtd) || 1, tipo: mk.form.tipo, categoria_id: mk.cat.categoria_id, atributos: atributos });
            mk.msg = "Enviado para o Mercado Livre. " + (r.anuncio && r.anuncio.status === "under_review" ? "O anúncio está em revisão." : "O anúncio pode levar alguns minutos para aparecer.");
            mk.msgErro = false; toast("Produto publicado no Mercado Livre");
            await carregar();
        } catch (e) { mk.msg = e.message; mk.msgErro = true; await carregar(); }
        mk.enviando = false; desenhar();
    }

    // ---------- desenho ----------
    function htmlConta() {
        var s = mk.status;
        var ml;
        if (mk.carregando && !s) ml = '<span class="mkt-sub">Verificando…</span>';
        else if (s && s.conectado) ml = '<span class="mkt-sub">Loja: ' + esc((s.conta && s.conta.apelido) || "conectada") + "</span>";
        else ml = '<span class="mkt-sub">Nenhuma conta conectada</span>';
        var acoes = s && s.conectado
            ? pill("active").replace("Ativo", "Conectado") + ' <button type="button" class="btn btn-outline mkt-btn-p" data-mkt="desconectar">Desconectar</button>'
            : '<button type="button" class="btn btn-primary" data-mkt="conectar"' + (mk.erro ? " disabled" : "") + ">Conectar conta</button>";
        return '<div class="mkt-contas">' +
            '<div class="mkt-conta"><span class="mkt-logo mkt-ml" aria-hidden="true">ML</span><div class="mkt-nome"><strong>Mercado Livre</strong>' + ml + '</div><div class="mkt-acoes">' + acoes + "</div></div>" +
            '<div class="mkt-conta mkt-off"><span class="mkt-logo mkt-sp" aria-hidden="true">S</span><div class="mkt-nome"><strong>Shopee</strong><span class="mkt-sub">Em breve</span></div></div>' +
            "</div>" + (mk.erro ? '<div class="mkt-aviso">' + esc(mk.erro) + "</div>" : "");
    }
    function htmlBusca() {
        var q = norm(mk.busca);
        var lista = produtos().filter(function (p) { return !q || norm(p.name + " " + (p.sku || "") + " " + (p.category || "")).indexOf(q) >= 0; }).slice(0, 30);
        var linhas = lista.map(function (p) {
            var a = anuncioDe(p.id), img = foto(p);
            return '<button type="button" class="mkt-prod' + (mk.sel && String(mk.sel.id) === String(p.id) ? " sel" : "") + '" data-mkt-prod="' + esc(p.id) + '">' +
                (img ? '<img src="' + esc(img) + '" alt="" loading="lazy">' : '<span class="mkt-semfoto">sem foto</span>') +
                '<span class="mkt-prod-txt"><strong>' + esc(p.name) + "</strong><small>" + esc(p.sku || "") + " · " + dinheiro(p.price) + (p.stock != null && p.stock !== "" ? " · estoque " + esc(p.stock) : "") + "</small></span>" +
                (a ? pill(a.status) : "") + "</button>";
        }).join("");
        return '<div class="card"><div class="card-header"><strong>Escolha o produto</strong></div><div class="card-body mkt-col">' +
            '<label class="mkt-lbl">Procurar no catálogo<input type="search" id="mkt-busca" value="' + esc(mk.busca) + '" placeholder="Nome, código ou categoria" autocomplete="off"></label>' +
            '<div class="mkt-lista">' + (linhas || '<p class="mkt-sub">Nenhum produto encontrado.</p>') + "</div></div></div>";
    }
    function htmlForm() {
        if (!mk.sel) return '<div class="card"><div class="card-body"><p class="mkt-sub">Toque num produto para preparar o anúncio.</p></div></div>';
        var p = mk.sel, a = anuncioDe(p.id), img = foto(p);
        var cat = "";
        if (mk.catCarregando) cat = '<p class="mkt-sub">Buscando a categoria certa…</p>';
        else if (mk.cat && mk.cat.erro) cat = '<div class="mkt-aviso">' + esc(mk.cat.erro) + '</div><button type="button" class="btn btn-outline" data-mkt="categoria">Tentar de novo</button>';
        else if (mk.cat) {
            var opts = (mk.cat.sugestoes || []).map(function (s) { return '<option value="' + esc(s.id) + '"' + (s.id === mk.cat.categoria_id ? " selected" : "") + ">" + esc(s.nome) + "</option>"; }).join("");
            var obr = (mk.cat.obrigatorios || []).filter(function (x) { return x.id !== "ITEM_CONDITION" && x.id !== "SELLER_SKU"; }).map(function (x) {
                var v = mk.attrs[x.id] || "";
                var campo = (x.valores || []).length
                    ? '<select data-mkt-attr="' + esc(x.id) + '"><option value="">Escolha…</option>' + x.valores.map(function (o) { return '<option value="' + esc(o.id) + '"' + (o.id === v ? " selected" : "") + ">" + esc(o.nome) + "</option>"; }).join("") + "</select>"
                    : '<input type="text" data-mkt-attr="' + esc(x.id) + '" value="' + esc(v) + '">';
                return '<label class="mkt-lbl">' + esc(x.nome) + campo + "</label>";
            }).join("");
            cat = '<label class="mkt-lbl">Categoria no Mercado Livre<select id="mkt-cat">' + (opts || "<option>Nenhuma sugestão</option>") + "</select></label>" +
                (obr ? '<div class="mkt-grade">' + obr + "</div>" : "");
        }
        return '<div class="card"><div class="card-header"><strong>Anúncio no Mercado Livre</strong>' + (a ? pill(a.status) : "") + '</div><div class="card-body mkt-col">' +
            '<div class="mkt-resumo">' + (img ? '<img src="' + esc(img) + '" alt="">' : "") + "<div><strong>" + esc(p.name) + '</strong><span class="mkt-sub">Fotos, descrição e código vêm do cadastro do produto.</span></div></div>' +
            (a && a.link ? '<a href="' + esc(a.link) + '" target="_blank" rel="noopener">Ver anúncio publicado</a>' : "") +
            (a && a.ultimo_erro ? '<div class="mkt-aviso">Último erro: ' + esc(a.ultimo_erro) + "</div>" : "") +
            '<div class="mkt-grade">' +
            '<label class="mkt-lbl">Preço no Mercado Livre (R$)<input type="text" inputmode="decimal" id="mkt-preco" value="' + esc(mk.form.preco) + '"></label>' +
            '<label class="mkt-lbl">Quantidade<input type="number" min="1" id="mkt-qtd" value="' + esc(mk.form.qtd) + '"></label>' +
            '<label class="mkt-lbl">Tipo de anúncio<select id="mkt-tipo"><option value="classico"' + (mk.form.tipo === "classico" ? " selected" : "") + '>Clássico</option><option value="premium"' + (mk.form.tipo === "premium" ? " selected" : "") + ">Premium (parcelado sem juros)</option></select></label>" +
            "</div>" + cat +
            (mk.msg ? '<div class="' + (mk.msgErro ? "mkt-aviso" : "mkt-ok") + '" role="status">' + esc(mk.msg) + "</div>" : "") +
            '<button type="button" class="btn btn-primary mkt-publicar" data-mkt="publicar"' + (mk.enviando || !(mk.status && mk.status.conectado) ? " disabled" : "") + ">" +
            (mk.enviando ? "Publicando…" : a && a.anuncio_id ? "Publicar de novo" : "Publicar no Mercado Livre") + "</button>" +
            (!(mk.status && mk.status.conectado) ? '<span class="mkt-sub">Conecte a conta do Mercado Livre para publicar.</span>' : "") +
            "</div></div>";
    }
    function htmlAnuncios() {
        var l = (mk.status && mk.status.anuncios) || [];
        if (!l.length) return "";
        var nomes = {}; produtos().forEach(function (p) { nomes[String(p.id)] = p.name; });
        return '<div class="card"><div class="card-header"><strong>Anúncios publicados</strong><button type="button" class="btn btn-outline mkt-btn-p" data-mkt="atualizar">Atualizar</button></div><div class="card-body mkt-anuncios">' +
            l.map(function (a) {
                return '<div class="mkt-anuncio"><div><strong>' + esc(nomes[a.produto_id] || "Produto " + a.produto_id) + '</strong><span class="mkt-sub">' +
                    esc(a.anuncio_id || "—") + (a.preco ? " · " + dinheiro(a.preco) : "") + "</span></div>" + pill(a.status) +
                    (a.link ? ' <a href="' + esc(a.link) + '" target="_blank" rel="noopener">Abrir</a>' : "") + "</div>";
            }).join("") + "</div></div>";
    }
    function desenhar() {
        var r = raiz(); if (!r) return;
        var foco = document.activeElement && document.activeElement.id === "mkt-busca";
        r.innerHTML = '<div class="mkt">' +
            '<div class="mkt-topo"><div><h2>🛍️ Marketplaces</h2><p>Publique produtos do catálogo no Mercado Livre. Preço, estoque e fotos saem daqui do PDV.</p></div></div>' +
            htmlConta() + '<div class="mkt-duas">' + htmlBusca() + htmlForm() + "</div>" + htmlAnuncios() + "</div>";
        if (foco) { var b = document.getElementById("mkt-busca"); if (b) { b.focus(); b.setSelectionRange(b.value.length, b.value.length); } }
    }

    // ---------- eventos ----------
    document.addEventListener("click", function (e) {
        var t = e.target; if (!t.closest || !t.closest("#mkt-raiz")) return;
        var pr = t.closest("[data-mkt-prod]"); if (pr) return escolher(pr.getAttribute("data-mkt-prod"));
        var b = t.closest("[data-mkt]"); if (!b) return;
        var a = b.getAttribute("data-mkt");
        if (a === "conectar") conectar(b);
        else if (a === "desconectar") desconectar(b);
        else if (a === "publicar") publicar();
        else if (a === "categoria") buscarCategoria();
        else if (a === "atualizar") carregar();
    });
    document.addEventListener("input", function (e) {
        var t = e.target; if (!t.closest || !t.closest("#mkt-raiz")) return;
        if (t.id === "mkt-busca") { mk.busca = t.value; desenhar(); }
        else if (t.id === "mkt-preco") mk.form.preco = t.value;
        else if (t.id === "mkt-qtd") mk.form.qtd = t.value;
        else if (t.hasAttribute("data-mkt-attr")) mk.attrs[t.getAttribute("data-mkt-attr")] = t.value;
    });
    document.addEventListener("change", function (e) {
        var t = e.target; if (!t.closest || !t.closest("#mkt-raiz")) return;
        if (t.id === "mkt-tipo") mk.form.tipo = t.value;
        else if (t.id === "mkt-cat") buscarCategoria(t.value);
        else if (t.hasAttribute("data-mkt-attr")) mk.attrs[t.getAttribute("data-mkt-attr")] = t.value;
    });

    API.abrir = function () { desenhar(); carregar(); };

    // volta do login do Mercado Livre: #marketplaces?ml=…
    function verRetorno() {
        var h = location.hash || "";
        if (h.indexOf("#marketplaces") !== 0) return;
        var m = h.match(/[?&]ml=([^&]*)/), txt = m ? decodeURIComponent(m[1]) : "";
        history.replaceState(null, "", location.pathname + location.search);
        var tentar = function (n) {
            if (db() && pdv().irPara) { pdv().irPara("mkt"); if (txt) toast(txt === "conectado" ? "Mercado Livre conectado!" : txt); }
            else if (n > 0) setTimeout(function () { tentar(n - 1); }, 700);
        };
        tentar(15);
    }
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", verRetorno); else verRetorno();
})();
