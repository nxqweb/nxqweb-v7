# Template word translations: UNCHECKED DRAFTS (2026-12-10)

**Status: NOT reviewed by a native reader. Do not wire these into any template, and do not tell any client or visitor that a language is "supported" because a draft exists.**
They are machine-style first drafts of the few fixed words the site template shows (navigation labels, buttons). The client's own text (their services, prices, story) is separate and must be translated by the client or a real translator.

Rule to promote a language: a native reader checks every line below, the check date and reader's role are written beside the language (no names), and the language is added to `_shared/site-languages.mjs` plus a test. Until then the language stays out of the picker.
Right-to-left (Arabic) additionally needs a layout check with real Arabic text.

| Key | English | Spanish (es) | French (fr) | Portuguese (pt) | Arabic (ar) |
|---|---|---|---|---|---|
| nav.home | Home | Inicio | Accueil | Início | الرئيسية |
| nav.services | Services | Servicios | Services | Serviços | الخدمات |
| nav.about | About | Nosotros | À propos | Sobre | من نحن |
| nav.contact | Contact | Contacto | Contact | Contato | اتصل بنا |
| cta.book | Book now | Reservar ahora | Réserver | Reservar agora | احجز الآن |
| cta.shop | Shop | Tienda | Boutique | Loja | المتجر |
| cta.call | Call us | Llámanos | Appelez-nous | Ligue para nós | اتصل بنا هاتفياً |
| form.send | Send message | Enviar mensaje | Envoyer le message | Enviar mensagem | إرسال الرسالة |
| lang.label | Language | Idioma | Langue | Idioma | اللغة |

Known doubts to give the reader: Portuguese varies between Brazil and Portugal (Contato vs Contacto); Arabic "Call us" and "Contact" need a choice of wording and a dialect-neutral check; "Nosotros" may be preferred as "Quiénes somos" in Spanish sites.
Ending: this file is data only; no code or test reads it, and the language tests do not change.
