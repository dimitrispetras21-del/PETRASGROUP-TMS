// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// NATIONAL LOAD BOARD — the sheet over the Weekly National v5 (global WN5Loads)
// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Wave 1 of docs/national-v5/load-board-2026-11-29/BUILD-PROPOSAL.md: the approved prototype (prototype.html, owner
// 30/11) brought into the app behind FEATURES.WN_LOADS (open for everyone since 8/12, wave 5). It touches no role:
//   · the state and the acts are core/load-board.js (held to the prototype's rules by tests/load-board.test.js);
//   · the drawing, the dragging, the typing and the keys below are the prototype's own, ported as they are, so what the
//     owner signed off on is what runs. Lines that differ from it differ only for the reasons named where they stand.
// Why a Shadow DOM: the prototype's CSS uses short class names (.row, .day, .frame, .tot …) that the app also uses. In
// a shadow root its CSS ports verbatim and neither side can break the other, now or when either changes (principle 3).
// Where the data comes from: an adapter { load(): Promise<data>, write(p, done) }. Wave 2a gives the real one: it reads
// GET /plan/loads (121) and writes «στον πίνακα» / «εκτός πίνακα» through POST /plan/loads/send. Every other act is
// refused by it and goes back, said, until wave 2b writes the loads (principle 1: nothing looks written that is not).
// A test rig may still set window.__LB_ADAPTER, which wins.
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════
(function () {
'use strict';

const CSS = `/* The look is the redesign system of the project (docs/design/redesign-2026-11): ink on white, hairlines, Manrope, colour only as a small signal.
   Tokens, the sheet over a page, the day cards, the segmented control, the tile and the dashed slot are taken from its _system.css. */
:host{--ink:#000010;--body:#333340;--help:#666873;--faint:#A9ABB3;--line:#E9EAEB;--line-2:#F1F2F4;--bg:#F5F6F7;--navy:#0B1929;
  --accent:#0B63CE;--link:#0A54B0;--accent-bg:#E6F0FC;--red:#C92A31;--amber:#A8520A;--amber-line:#E8B45A;
  --ease:cubic-bezier(.2,.8,.2,1);--shadow-float:0 24px 60px -24px rgba(10,18,32,.32),0 0 0 1px rgba(10,18,32,.06)}
*{box-sizing:border-box}
.lbw{height:100%;font:400 13.5px/1.35 'Manrope',system-ui,-apple-system,'Segoe UI',sans-serif;color:var(--body);background:var(--bg);overflow:hidden;-webkit-font-smoothing:antialiased}
button,select,input{font:inherit;color:inherit}
button{border:0;background:none;cursor:pointer;padding:0}
h1,h2,h3{margin:0}
.sp{flex:1}
:focus-visible{outline:2px solid var(--accent);outline-offset:2px;border-radius:6px}

/* ---------- behind: a rough stand-in of the Weekly (not a design of it) ---------- */
.plate svg{width:14px;height:14px;stroke:currentColor;fill:none;stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round}

/* ---------- the board: a sheet that opens over the Weekly and covers it ---------- */
.ov{position:fixed;inset:0;z-index:10;background:rgba(0,0,16,.5);-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px);padding:20px 22px;display:grid}
.ov[hidden]{display:none}
.panel input{-webkit-user-select:text;user-select:text}
.panel{-webkit-user-select:none;user-select:none;position:relative;min-height:0;min-width:0;background:var(--bg);border-radius:24px;box-shadow:var(--shadow-float);display:grid;grid-template-rows:auto auto minmax(0,1fr);overflow:hidden}
.ph{display:flex;align-items:center;gap:14px;height:64px;padding:0 16px 0 26px;background:#fff;border-bottom:1px solid var(--line)}
.ph h2{font-size:24px;font-weight:400;letter-spacing:-.5px;color:var(--ink);margin-right:6px}
.tabs{display:inline-flex;flex:none;background:var(--bg);border-radius:999px;padding:3px}
.tabs button{height:32px;padding:0 14px;border-radius:999px;display:inline-flex;align-items:center;gap:8px;font-weight:500;color:var(--help);transition:color 120ms}
.tabs button.on{background:#fff;color:var(--ink);box-shadow:0 1px 2px rgba(0,0,0,.08)}
.tabs b{font-weight:600;font-variant-numeric:tabular-nums}
.bad{color:var(--red);font-weight:600}
/* the list of the local loads that are not done yet: a quiet word and a count in the head; the list opens under it */
.lwrap{position:relative;flex:none}
.lchip{height:32px;padding:0 12px;border:1px solid var(--line);border-radius:999px;font-weight:500;color:var(--body);white-space:nowrap}
.lchip b{font-weight:700;color:var(--ink);font-variant-numeric:tabular-nums;margin-left:4px}
.lchip.on{background:var(--ink);border-color:var(--ink);color:#fff} .lchip.on b{color:#fff}
.lchip .nt{display:inline-block;vertical-align:-3px;margin-left:2px}
.lpop{position:absolute;left:0;top:40px;z-index:30;min-width:340px;max-height:320px;overflow-y:auto;padding:6px;border-radius:14px;background:#fff;box-shadow:var(--shadow-float)}
.lrow{display:flex;align-items:center;gap:10px;min-height:32px;padding:0 10px;border-radius:8px;cursor:pointer;font-variant-numeric:tabular-nums;white-space:nowrap}
.lrow span:first-child{font-weight:600;color:var(--ink);min-width:74px}
.lrow em{font-style:normal;font-size:12px;color:var(--help);min-width:54px}
.lrow .pls{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;color:var(--body)}
.lrow b{font-weight:700;color:var(--ink)}
.frame.flash{animation:flash 1100ms var(--ease)}
@keyframes flash{from{box-shadow:0 0 0 2px var(--accent)}to{box-shadow:0 0 0 2px transparent}}
/* what he has picked, before he carries it: the sum is the thing he is adding up to a truck */
.selp{display:inline-flex;align-items:center;gap:8px;height:32px;padding:0 4px 0 12px;border-radius:999px;background:var(--accent-bg);color:var(--link);font-weight:500;white-space:nowrap}
.selp b{font-weight:700;font-variant-numeric:tabular-nums}
.selp kbd{font:inherit;font-size:12px;padding:1px 6px;border-radius:5px;background:#fff}
.selp button{width:24px;height:24px;border-radius:50%;font-size:15px;line-height:1;color:var(--link)}
/* a write that takes long is said, quietly; one that fails is said in the bar at the bottom */
.wr{display:inline-flex;align-items:center;gap:7px;font-size:12.5px;color:var(--help);white-space:nowrap}
.wr:empty{display:none}
.wr::before{content:'';width:6px;height:6px;border-radius:50%;background:var(--help);animation:pulse 900ms ease-in-out infinite alternate}
@keyframes pulse{from{opacity:.25}to{opacity:1}}
.ic{flex:none;width:36px;height:36px;border-radius:10px;display:grid;place-items:center;color:var(--body);transition:background 120ms,transform 140ms var(--ease)}
.ic:active{transform:scale(.96)} .ic[disabled]{color:var(--faint);cursor:default}
.ic svg{width:17px;height:17px;stroke:currentColor;fill:none;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}
.ic.redo svg{transform:scaleX(-1)}
.pbw{min-height:0;overflow-x:auto;overflow-y:hidden}      /* only in a very narrow window do the two columns scroll sideways; the header and its × stay in reach */
.pb{display:grid;grid-template-columns:minmax(272px,352px) minmax(0,1fr);height:100%;min-width:580px}

/* left: the loads he sent here, a card per day; under each load its shipments */
.left{min-height:0;overflow-y:auto;padding:14px 8px 20px 18px}
.day{background:#fff;border-radius:16px;padding:1px 0 4px;margin-bottom:8px;transition:box-shadow 120ms}
.left.tg .day{box-shadow:inset 0 0 0 1.5px var(--accent)}
.dayh,.rday{display:flex;align-items:baseline;gap:10px;font-size:14.5px;font-weight:600;color:var(--ink)}
.dayh{padding:9px 60px 3px 16px}
.dayh b,.rday b{font-weight:500;font-size:13px;color:var(--help);font-variant-numeric:tabular-nums}
.dayh .bx{align-self:center;display:grid;margin-right:-3px} .dayh .bx svg{width:15px;height:15px;stroke:var(--help);fill:none;stroke-width:1.5;stroke-linecap:round;stroke-linejoin:round}      /* the stock is a place, not a day: one small sign before its name */
.oh .since{margin-left:9px;font-size:12px;font-weight:500;color:var(--help)}      /* in the stock an order says which day it was for; nothing more */
.dayh.past,.dayh.past b{color:var(--help)}      /* a day that has passed steps back, on both sides. What still waits under it keeps its ink. Nothing on this board is red: owner 30/11, «δεν μου άρεσε αυτό με το κόκκινο» */
.empty{padding:26px 16px;color:var(--help);text-align:center}
/* a load: its reference stands on top, and one spine in its colour starts UNDER the reference and runs beside its points (owner 30/11:
   «θέλω το χρωματιστό περιθώριο να ξεκινάει κάτω από το reference»). The end of the reference is written in the same colour.
   The colour is never alone: the reference is always there to read. --oh is the height of the head: the spine reads it, so the two cannot drift */
.ord{--oh:24px;position:relative;padding:3px 10px 3px 32px}
.ord + .ord::before{content:'';position:absolute;left:16px;right:16px;top:0;border-top:1px solid var(--line-2)}
.ord::after{content:'';position:absolute;left:16px;top:calc(var(--oh) + 8px);bottom:8px;width:4px;border-radius:2px;background:var(--c)}
.ord.done::after{opacity:.35}                                 /* all of it is placed: the colour steps back, it does not go away (it is how he finds it on the right) */
.left .row,.left .oh{scroll-margin-top:12px}
/* the order stands on top, by itself: a heading, not one more line of the list (owner 30/11: «το order θέλω να βγαίνει πάνω μόνο του, να μην φαίνεται ως σημείο»).
   Larger and heavier than a line, at the left edge where its colour begins; the points of the order sit under it, a step further in. 24px and not more: at 30 a full week on the left passed two screens, at 26 the sixth order fell off the first screen */
.oh{position:relative;display:flex;align-items:center;height:var(--oh);margin-left:-16px;padding:0 50px 0 0;font-size:12.5px;color:var(--help);cursor:grab;user-select:none;touch-action:none;font-variant-numeric:tabular-nums}
/* it carries its WHOLE reference (owner 30/11); the end of it, which is what every line on the right carries, is the part in the order's colour */
.oh .ref{font-size:15px;font-weight:700;letter-spacing:.01em;color:var(--c)}
.oh .ref i{font-style:normal;font-weight:600;color:var(--help)}
.oh.done{cursor:default;color:#6F7380}

/* one line = one shipment: location and pallets; in a frame also the mark and the reference of its load */
.row{position:relative;display:flex;align-items:center;gap:8px;min-height:26px;padding:2px 26px 2px 6px;border-radius:8px;color:var(--ink);cursor:grab;user-select:none;touch-action:none}
.row .mk{flex:none;width:5px;height:16px;border-radius:2.5px;background:var(--c)}
.left .row .mk{display:none}
/* the name is never cut: a long one goes to a second line. The few states that need a word sit next to it, and under it when there is no room */
.pl{flex:1;min-width:0;display:flex;flex-wrap:wrap;align-items:center;column-gap:6px;row-gap:1px;font-weight:500;line-height:1.25}
.nm{min-width:0;overflow-wrap:break-word}
.pl small{flex-basis:100%;font-weight:400;font-size:12px;color:var(--help)}                         /* picked up there before the hub */
.rf{flex:none;font-size:12px;font-weight:700;color:var(--c);font-variant-numeric:tabular-nums}
/* the numbers stand in one column. Left: what still waits, and «/15» when that is not all of it. In a frame: what that load holds, nothing else */
.n{flex:none;display:flex;align-items:baseline;font-variant-numeric:tabular-nums}
.n b{min-width:26px;text-align:right;font-weight:600;font-size:14.5px}
.n small{font-size:12px;color:var(--help)}
.n s{color:var(--help)}                                                                               /* the one struck number on the board: what the order said, when he marked that some of it does not exist */
.left .n small{width:24px}
.row.over .n b{color:var(--amber)} .left .row.over{cursor:default}                                                                  /* the loads hold more of it than the order now says */
/* ONE sign for «look here» (owner 14/11: a small circle with «!», the message when the pointer is on it, no explanations standing on the screen).
   Amber: worth a look. Red is kept for the one thing that may shout on this board */
.nt{flex:none;width:16px;height:16px;border-radius:50%;box-shadow:inset 0 0 0 1.5px var(--amber);color:var(--amber);font-style:normal;font-size:11px;font-weight:700;line-height:16px;text-align:center;cursor:help}
.tip{position:fixed;left:0;top:0;z-index:120;max-width:280px;padding:7px 10px;border-radius:10px;background:var(--ink);color:#fff;font-size:12.5px;font-weight:500;line-height:1.35;box-shadow:var(--shadow-float);pointer-events:none}
.tip[hidden]{display:none}
/* all of it is in a frame: the line stays in its place and gives up its ink. It is still text he reads (it is how he checks what he has placed): 4.7:1 on white */
.row.done{color:#6F7380;cursor:default}
.row.done .pl{font-weight:400} .row.done .n b{font-weight:500} .row.done .n small,.row.done .n s{color:inherit}
.row.done.just{animation:fade 260ms var(--ease)}
@keyframes fade{from{color:var(--ink)}}
.row.lift{opacity:.35}
.row.hl{background:var(--bg)}
.row.sel{background:var(--accent-bg)}
.row.cur{box-shadow:inset 0 0 0 1.5px var(--accent)}
.row.in{animation:in 240ms var(--ease)}
@keyframes in{from{opacity:.3;transform:translateY(3px)}to{opacity:1;transform:none}}
.row.free .mk,.row.lost .mk{background:#C9CDD4} .row.free .rf{color:var(--faint);font-weight:400}                                        /* typed straight into a frame, no load behind it yet */
.row.free .rf{margin:0 -4px;padding:0 4px;border-radius:5px;cursor:pointer}      /* the «—» is where a line without an order gets one */
.frame.typing{align-self:start;padding:4px 0 6px}
.lk{position:fixed;left:0;top:0;z-index:110;width:336px;max-width:calc(100vw - 16px);padding:6px;border-radius:14px;background:#fff;box-shadow:var(--shadow-float)}
.lkrow{display:flex;align-items:center;gap:8px;width:100%;min-height:30px;padding:0 8px;border-radius:8px;text-align:left;color:var(--ink);font-variant-numeric:tabular-nums}
.lkrow em{flex:none;min-width:60px;font-style:normal;font-size:12.5px;color:var(--help)} .lkrow b{flex:none;min-width:40px;font-size:12px;font-weight:700;color:var(--c)} .lkrow span{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-weight:500} .lkrow i{flex:none;font-style:normal;font-weight:600}
.lkrow:hover,.lkrow:focus-visible{background:var(--bg);outline:0}
.lkin{display:block;width:100%;height:30px;margin-top:4px;border:1px solid #D9DBE0;border-radius:8px;padding:0 9px;font:inherit;color:var(--ink);background:#fff}
.lkin:first-child{margin-top:0}
.lkin:focus{outline:0;border-color:var(--accent);box-shadow:0 0 0 3px var(--accent-bg)}
.lkin.bad{border-color:var(--red);box-shadow:0 0 0 3px #FCEBEC}
/* wave 4: the order of a line is made in the national order form; the button comes after the orders that wait (most lines have one) */
.lkbtn{display:block;width:100%;height:30px;margin-top:4px;border:1px solid #D9DBE0;border-radius:8px;color:var(--accent);font-weight:600;background:#fff}
.lkbtn:first-child{margin-top:0}
.lkbtn:hover,.lkbtn:focus-visible{background:var(--accent-bg);outline:0}
.lkrow:focus-visible,.lkbtn:focus-visible{box-shadow:0 0 0 3px var(--accent-bg)}
.lkrow+.lkbtn{margin-top:6px;box-shadow:0 -7px 0 -6px #E6E8EC}
/* 131: the one question of the board, before confirmed pallets are taken back. A native modal dialog: the sheet behind it is inert, the focus stays in
   it, Escape is «Άκυρο» */
.cf{width:440px;max-width:calc(100vw - 32px);margin:auto;padding:20px 22px 16px;border:0;border-radius:16px;background:#fff;color:var(--body);box-shadow:var(--shadow-float);overscroll-behavior:contain}
.cf::backdrop{background:rgba(0,0,16,.36);overflow:hidden;overscroll-behavior:contain}
.cf h1{font-size:17px;font-weight:600;line-height:1.3;color:var(--ink)}
.cf p{margin:8px 0 0}
.cf ul{margin:12px 0 0;padding:10px 14px 10px 30px;max-height:40vh;overflow-y:auto;border-radius:10px;background:var(--bg);color:var(--ink);font-variant-numeric:tabular-nums}
.cf li+li{margin-top:6px}
.cf form{display:flex;justify-content:flex-end;gap:8px;margin-top:18px}
.cf button{height:34px;padding:0 16px;border:1px solid #D9DBE0;border-radius:999px;background:#fff;color:var(--ink);font-weight:600}
.cf button:hover{background:var(--bg)}
.cf button.go{border-color:var(--accent);background:var(--accent);color:#fff}
.cf button.go:hover{border-color:var(--link);background:var(--link)}
/* the line whose order is being written in the form: it is the one the form will tie */
.row.free.pending{box-shadow:inset 3px 0 0 var(--accent)}
.row.lost .rf{color:var(--help);font-weight:500;text-decoration:line-through}      /* its order was deleted outside: the reference is still there to read (5.6:1), struck */
/* the small round controls: quiet until the pointer is on their line */
.x,.back,.cp{position:absolute;right:3px;top:50%;width:20px;height:20px;margin-top:-10px;border-radius:50%;display:grid;place-items:center;color:var(--help);font-size:15px;line-height:1;cursor:pointer;opacity:0;transition:opacity 120ms,background 120ms}
.oh .back{right:3px}
.cp svg{width:13px;height:13px;stroke:currentColor;fill:none;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}
.cp.ok{opacity:1;color:#067A46}
.frame .row .n{cursor:text}
@media (hover:hover){
  .ic:not([disabled]):hover{background:var(--bg)}
  .row:not(.done):not(.sel):hover{background:var(--bg)}
  .row:hover .x,.oh:hover .back,.frame:hover .cp,.frame:hover .add,.frame:hover .loc{opacity:1}
  .loc:not(.on):hover{background:var(--bg);color:var(--ink)}
  .x:hover,.back:hover,.cp:hover{background:#E6E8EC;color:var(--ink)}
  .frame .row .n:hover b{text-decoration:underline}
  .orow:hover,.lrow:hover{background:var(--bg)}
  .lchip:not(.on):hover{background:var(--bg)}
  .date:hover{background-color:var(--bg)}
}
@media (hover:none){ .x,.back,.cp,.add,.loc{opacity:1} }
/* only what he sends is on the board: the loads that are not here wait in one quiet line at the top, and come in with one click */
.outh{display:flex;align-items:center;gap:8px;width:100%;height:36px;margin-bottom:10px;padding:0 14px;border:1px dashed #C9CDD4;border-radius:999px;color:var(--body);font-weight:500}
.outh b{font-weight:600;color:var(--ink);font-variant-numeric:tabular-nums}
.outh svg{width:12px;height:12px;margin-left:auto;stroke:var(--help);fill:none;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round;transition:transform 160ms var(--ease)}
.outh.on svg{transform:rotate(180deg)}
.outs{background:#fff;border-radius:16px;padding:6px 8px;margin:-2px 0 10px}
.orow{display:flex;align-items:center;gap:10px;min-height:32px;padding:0 8px;border-radius:8px;font-size:13px;cursor:pointer;font-variant-numeric:tabular-nums}
.orow b{font-weight:600;color:var(--ink)}
.orow .pls{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:var(--help)}
.orow i{width:22px;height:22px;border-radius:50%;border:1px solid #D5D8DD;display:grid;place-items:center;font-style:normal;color:var(--help);font-size:14px;line-height:1}

/* right: the formation. Day by day, the frames he drags into; each has its own date */
.right{min-height:0;overflow-y:auto;padding:14px 22px 26px 10px}
.frames{display:grid;grid-template-columns:repeat(auto-fill,minmax(232px,1fr));gap:8px 10px;align-items:stretch}      /* the loads of one row stand at one height */
.rday{grid-column:1/-1;align-items:center;min-height:28px;margin-top:6px;padding:0 6px;border-radius:8px}
.rday:first-child{margin-top:0}
.rday.tg{color:var(--link);background:var(--accent-bg);box-shadow:inset 0 0 0 1.5px var(--accent)}      /* where what he carries will land is never in doubt */
.rday.past{color:var(--help)}
.rday > span:first-child{min-width:124px}      /* the «+» of the empty days stand in one column, whatever the length of the day's name */
/* a day with nothing built yet takes one line: its name and the place to start its first load */
.rday .plus{height:26px;min-width:72px;display:grid;place-items:center;border:1px dashed #C9CDD4;border-radius:999px;color:var(--help);font-style:normal;font-size:15px;font-weight:400;line-height:1}
.rday.tg .plus,.frame.new.tg{border:1px solid var(--accent);background:var(--accent-bg);color:var(--link)}
.frame{position:relative;display:flex;flex-direction:column;background:#fff;border-radius:14px;padding:6px 6px 4px 8px;transition:box-shadow 120ms}
.frame.tg{box-shadow:0 0 0 2px var(--accent);background:#FAFCFF}
.fh{position:relative;display:flex;align-items:center;gap:8px;height:26px;padding:0 26px 0 6px}
/* the day of a frame is the day it sits under; the control to change it is a small calendar, not the date written once more */
.date{appearance:none;-webkit-appearance:none;width:28px;height:26px;margin-left:-4px;border:0;border-radius:8px;padding:0;color:transparent;cursor:pointer;
  background:transparent url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16' fill='none' stroke='%23666873' stroke-width='1.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Crect x='2.5' y='3.5' width='11' height='10' rx='2'/%3E%3Cpath d='M2.5 6.5h11M5.5 2v3M10.5 2v3'/%3E%3C/svg%3E") no-repeat center/15px}
.date option{color:#000010}
/* «Τοπικό»: the load goes to the local driver. Off, it is a quiet word that shows when the pointer is on the load; on, it stays, in ink */
.loc{flex:none;height:20px;padding:0 8px;border:1px solid #D5D8DD;border-radius:999px;font-size:11.5px;font-weight:600;line-height:18px;color:var(--help);opacity:0;transition:opacity 120ms,background 120ms}
.loc.on{opacity:1;background:var(--ink);border-color:var(--ink);color:#fff}
.plate{display:flex;align-items:center;gap:6px;min-width:0;height:24px;margin:0 26px 2px 6px;font-size:12.5px;color:var(--help);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.plate i{flex:none;width:20px;height:20px;border-radius:6px;background:var(--ink);color:#fff;display:grid;place-items:center}
.plate svg{width:12px;height:12px}
/* the total of a load, as at the foot of a truck in his sheet; the thin line under it is how full the truck is. Over the truck: amber, and by how much */
.tot{margin-left:auto;min-width:26px;text-align:right;font-weight:700;font-size:14.5px;color:var(--ink);font-variant-numeric:tabular-nums;white-space:nowrap}
.tot small{font-weight:600;font-size:12px;margin-left:4px}
.tot.over{color:var(--amber)}
.tot.pre{color:var(--link)} .tot.pre.over{color:var(--amber)}      /* while he carries over the load: what its total will be if he lets go here */
.cap{height:3px;border-radius:2px;background:var(--line);margin:1px 26px 3px 6px;overflow:hidden}
.cap i{display:block;height:100%;border-radius:2px;background:var(--help)}
.cap.over i{background:var(--amber)}
/* an hour is a note beside the name: small, grey, never in the way. Where there is none, a clock shows only under the pointer and takes no room in the line */
.hr{flex:none;margin:0 -3px;padding:0 3px;border-radius:5px;font-size:12px;font-weight:500;color:var(--help);font-variant-numeric:tabular-nums;white-space:nowrap;cursor:text}
.hr.none{position:relative;width:0;margin:0 0 0 -8px;padding:0;cursor:pointer}
.hr.none i{position:absolute;right:0;top:50%;width:20px;height:20px;margin-top:-10px;border-radius:50%;display:grid;place-items:center;color:var(--help);background:var(--bg);opacity:0;transition:opacity 120ms,background 120ms}
.hr.none svg{width:13px;height:13px;stroke:currentColor;fill:none;stroke-width:1.5;stroke-linecap:round;stroke-linejoin:round}
@media (hover:hover){ .row.free:hover .rf{color:var(--link)} .row.free .rf:hover{background:var(--accent-bg)} .row:hover .hr.none i{opacity:1} .hr.none i:hover,.hr:not(.none):hover{background:#E6E8EC;color:var(--ink)} }
@media (hover:none){ .hr.none{width:20px;margin:0} .hr.none i{position:static;margin:0;opacity:1} }
.lbw.carrying .hr.none i{opacity:0!important}
.row .hin{flex:none;width:11ch;height:22px;border:0;border-radius:6px;padding:0 5px;font-weight:500;font-size:12px;font-variant-numeric:tabular-nums;color:var(--ink);background:#fff;outline:2px solid var(--accent)}
.row .hin.bad{outline-color:var(--red)}
.row .nin{width:4ch;height:22px;border:0;border-radius:6px;padding:0 3px;text-align:right;font-weight:600;font-size:14.5px;color:var(--ink);background:#fff;outline:2px solid var(--accent)}
.row .nin.bad{outline-color:var(--red)} .addin input.bad{border-color:var(--red);box-shadow:0 0 0 3px #FCEBEC}
.add{height:16px;margin:auto 26px 0 6px;border-radius:8px;display:grid;place-items:center;color:var(--faint);font-size:15px;line-height:1;cursor:pointer;opacity:0;transition:opacity 120ms}
.addin{display:grid;grid-template-columns:minmax(0,1fr) 56px;gap:6px;margin:4px 26px 2px 6px}
.addin input{height:30px;min-width:0;border:1px solid #D9DBE0;border-radius:8px;padding:0 9px;color:var(--ink);background:#fff}
.addin input:focus{outline:0;border-color:var(--accent);box-shadow:0 0 0 3px var(--accent-bg)}
.addin input.bad:focus{border-color:var(--red);box-shadow:0 0 0 3px #FCEBEC}      /* a refused place stays red while he retypes it: the focus blue would hide the very state the strip talks about */
.addin input:last-child{text-align:right;font-weight:600}
.frame.new{display:grid;place-items:center;align-self:start;height:40px;border:1px dashed #C9CDD4;background:none;color:var(--help);font-size:16px}      /* the place for the next load is a slim strip, never the biggest thing in the row */
/* where a line will land among the stops of a load */
.ins{position:fixed;left:0;top:0;z-index:90;height:2px;border-radius:2px;background:var(--accent);pointer-events:none}

/* what he carries rides beside and below the pointer, never on top of the place he is aiming at; it carries the reference, because five lines may have the same name */
.fly{position:fixed;left:0;top:0;z-index:100;pointer-events:none;background:#fff;border-radius:10px;box-shadow:var(--shadow-float)}
.fly .x,.fly .back{display:none}
/* dropped on the head of a load that cannot take all of it: only what fits goes in, and the head says how many that is while he is over it.
   Real text in the head (not a decoration): it must be there to read, with nothing on top of it */
.fitp{flex:none;height:20px;padding:0 9px;border-radius:999px;background:var(--accent);color:#fff;font-size:11.5px;font-weight:600;line-height:20px;white-space:nowrap}
.frame[data-fit] .loc{display:none}
/* while something is in his hand, nothing that only shows under the pointer shows: the word «Τοπικό», copy, +, × */
.lbw.carrying .loc:not(.on),.lbw.carrying .cp,.lbw.carrying .add,.lbw.carrying .x,.lbw.carrying .back{opacity:0!important}
/* what he carries says how many lines and pallets go together */
.fly .more{position:absolute;right:-8px;top:-12px;height:20px;padding:0 8px;border-radius:999px;background:var(--accent);color:#fff;font-size:11.5px;font-weight:600;line-height:20px;white-space:nowrap}
.fly .more:empty{display:none}
/* what the board has to say sits in a strip under its head and pushes the two columns down: a notice that stays until he closes it must never lie on top of a load */
#msg{display:flex;flex-direction:column;align-items:flex-start;gap:6px;min-width:0}
#msg:not(:empty){padding:10px 22px 0 18px}
.msg{display:flex;align-items:center;gap:10px;max-width:calc(100% - 40px);padding:10px 12px 10px 14px;border-radius:14px;background:var(--ink);color:#fff;font-weight:500}
.msg i{flex:none;width:7px;height:7px;border-radius:50%;background:#FF6B70}
.msg button{flex:none;width:24px;height:24px;border-radius:50%;color:rgba(255,255,255,.72);font-size:16px;line-height:1}

/* the strip of the prototype (not part of the design) */`;
const HTML = '<div class="lbw"><div class="ov" id="ov"><div class="panel"><div class="ph" id="ph"></div><div id="msg"></div>'
  + '<div class="pbw"><div class="pb"><div class="left" id="left"></div><div class="right" id="right"></div></div></div></div></div></div>';
// Manrope inside the sheet only, as the approved prototype has it (owner 5/12, E3); the Weekly underneath keeps Syne + DM Sans
const FONT = 'https://fonts.googleapis.com/css2?family=Manrope:wght@400;500;600;700&display=swap';
const NO_FROM = 'Δεν έχει οριστεί από ποια ημέρα ξεκινά ο πίνακας. Πες το στον Δημήτρη.';
// an order the base does not know (the prototype's own order from a reference, a fixture): it cannot be written, and it is said
const NOT_YET = 'Αυτή η παραγγελία δεν είναι ακόμη στη βάση: η κίνηση δεν γράφτηκε.';
// 126: a line without an order is written as a point of its own, at a place of the catalogue. Typed elsewhere (a fixture
// board) it has no place to be made at
const NO_PLACE = 'Η γραμμή χωρίς παραγγελία δεν έχει τοποθεσία του καταλόγου: σβήσ’ τη και γράψ’ τη ξανά από τη λίστα.';
// a line made by an act whose write the base refused or never answered: the later act that names it cannot be written
const NOT_FIRST_LINE = 'Η γραμμή χωρίς παραγγελία δεν γράφτηκε πρώτη, άρα ούτε αυτή η αλλαγή της.';
const LOAD_FAILED = 'Τα φορτία δεν φόρτωσαν. Δοκίμασε ξανά σε λίγο.';
const UNSURE = 'Δεν ήρθε απάντηση από τη βάση για μια κίνηση: ο πίνακας την ξαναδιαβάζει και δείχνει ό,τι κράτησε.';
const STALE = 'Ο πίνακας δεν ανανεώνεται από τη βάση αυτή τη στιγμή: ό,τι βλέπεις μπορεί να έχει αλλάξει. Δοκιμάζει ξανά μόνος του.';

const PAL = LoadBoard.PAL, dShort = LoadBoard.dShort, dLong = LoadBoard.dLong, dAdd = LoadBoard.dAdd, pals = LoadBoard.pals, hourOf = LoadBoard.hourOf;
function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
var IC = { undo: '<svg viewBox="0 0 16 16"><path d="M5.5 3.5L2.5 6.5l3 3"/><path d="M2.5 6.5h7a4 4 0 010 8H7"/></svg>', x: '<svg viewBox="0 0 16 16"><path d="M4 4l8 8M12 4l-8 8"/></svg>',
  truck: '<svg viewBox="0 0 16 16"><path d="M1.5 4h8v7h-8zM9.5 6.5h3l2 2.2V11h-5z"/><circle cx="4.5" cy="12" r="1.3"/><circle cx="11.5" cy="12" r="1.3"/></svg>',
  box: '<svg viewBox="0 0 16 16"><path d="M2 3.5h12v3H2z"/><path d="M3 6.5v6h10v-6"/><path d="M6.5 9h3"/></svg>',
  clock: '<svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="5.5"/><path d="M8 5v3.2l2 1.3"/></svg>' };
const cfg = { sayAfter: 600 };

let host = null, ctl = null;
function on() { return typeof featureOn === 'function' && featureOn('WN_LOADS'); }
function adapter() { return (typeof window !== 'undefined' && window.__LB_ADAPTER) || REAL; }
// days are the Athens calendar, as everywhere in the v5 board
function todayIso() { return new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Athens' }); }

/* ================= the base (wave 2a) ================= */
// E9 (owner 5/12): the board offers what waits from the day it opens, set once with the switch (config.js WN_LOADS_FROM)
function fromDay() { return typeof WN_LOADS_FROM === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(WN_LOADS_FROM) ? WN_LOADS_FROM : ''; }
const SIDE = { ANODOS: 'A', KATHODOS: 'K' };
// the read (121 plan_loads_read) → the engine's data. One engine order per order AND side: the sheet has a tab per side,
// and one order can have points on both. Its day is its earliest point's; it is on the board when a point of it is
// (the base sends all of an order's points together). A point's count is all of it that is not on a real trip yet:
// what waits, what he struck out (gone) and what sits on board loads.
function toData(ans) {
  const by = {}, rows = [], notes = {}, free = {};
  (ans.points || []).forEach(function (p) {
    const kind = SIDE[p.side]; if (!kind || !(p.n >= 1)) return;
    // 126 (owner 29/11, «πρώτα φορτίο, μετά παραγγελία»): a point with no order is a line he wrote on a load. It is drawn on
    // its load as a line without an order, never on the left as an order (it has no client and nothing waits of it)
    if (p.unordered) { free[p.shipment_id] = { free: p.place || '', loc: p.location_id == null ? null : p.location_id }; return; }
    const key = kind + ':' + (p.order_id != null ? 'o' + p.order_id : 'n' + p.nat_order_id);
    let r = by[key];
    // name: the order in plain words for what the board says about it (CLAUDE.md, messages without codes), never its reference
    if (!r) { r = by[key] = [kind, p.reference || p.client || '', p.day || ans.from, [], true, { key: key, order_id: p.order_id, nat_order_id: p.nat_order_id, client: p.client || '', ref: p.reference || '', places: [] }]; rows.push(r); }
    if (p.day && p.day < r[2]) r[2] = p.day;
    if (p.sent) r[4] = false;
    if (p.place && r[5].places.indexOf(p.place) < 0) r[5].places.push(p.place);
    // tot = the point's own pallets: when only n moves (pallets went on a Weekly truck) the order did not change
    r[3].push([p.place || '', p.n, '', '', { db: p.shipment_id, gone: p.not_there || 0, tot: p.pallets }]);
    // 125 (E6): what the international desk changed in this point and nobody here has marked yet, for its line's «!». A point all of whose
    // pallets are on Weekly trucks (n < 1, skipped above) is not on the board: its notices are the Weekly's (its notices strip)
    if (Array.isArray(p.notes) && p.notes.length) notes[p.shipment_id] = p.notes;
  });
  // E10 (owner 5/12): the order in plain words with the end of its reference last, «… · Δευ 7/12 (-7101)»
  const ref4 = function (x) { return String(x || '').slice(-4); };
  rows.forEach(function (r) { const m = r[5], pr = typeof PlainRef !== 'undefined' ? PlainRef : null, pl = m.places.join(', ');
    m.name = pr ? pr.order(r[0] === 'A' ? { client: m.client, from: pl, day: r[2], ref: ref4(m.ref) } : { client: m.client, to: pl, day: r[2], ref: ref4(m.ref) }) : (m.client || pl); delete m.places; });
  // 125 (E8): a point that left the national side (deleted, or changed so that it no longer goes through the hub) while it was in a load: the
  // base took its pallets out and it is no longer a point; its notice is said once, until marked
  const left = (ans.notices || []).map(function (n) { const d = n.data || {}, pr = typeof PlainRef !== 'undefined' ? PlainRef : null, ls = Array.isArray(d.loads) ? d.loads : [];
    const name = pr ? pr.order(d.side === 'ANODOS' ? { client: d.client, from: d.place, day: d.day, ref: ref4(d.reference) } : { client: d.client, to: d.place, day: d.day, ref: ref4(d.reference) }) : (d.client || '');
    return { id: n.id, text: LoadBoard.leftSay(ls.reduce(function (t, x) { return t + (+x.pallets || 0); }, 0), ls.length, name, d.why) }; });
  // what a board load carries of the other side is not drawn (a line of one side cannot sit in a load of the other); never hidden in silence
  const other = (ans.loads || []).reduce(function (t, l) { return t + (l.other || 0); }, 0),
        otherLoads = (ans.loads || []).filter(function (l) { return l.other > 0; }).length;
  const frames = (ans.loads || []).filter(function (l) { return SIDE[l.side]; }).map(function (l) {
    // the truck the Weekly gave it, as the sheet names a truck: plate first. A partner by its plates, else its name
    const truck = l.truck ? [l.truck, l.driver || ''] : l.partner ? [l.partner_plates || l.partner, l.partner_driver || ''] : null;
    return { key: l.rt_id + ':' + l.side, kind: SIDE[l.side], day: l.day, local: !!l.local, truck: truck,
      items: (l.lines || []).map(function (x) { const m = free[x.shipment_id]; return m ? [x.shipment_id, x.pallets, x.hour || '', m] : [x.shipment_id, x.pallets, x.hour || '']; }) };
  });
  // 126: the last hour written per side and place, keyed as the engine remembers them (side|place, lower case)
  const hours = {};
  (ans.hours || []).forEach(function (h) { const k = SIDE[h.side]; if (k && h.place && h.hour) hours[k + '|' + String(h.place).toLowerCase()] = h.hour; });
  return { kind: 'A', today: ans.today || todayIso(), orders: rows, frames: frames, other: other, otherLoads: otherLoads, notes: notes, left: left, hours: hours };
}
async function readBase() {
  const from = fromDay();
  if (!from) { const e = new Error('WN_LOADS_FROM is not set'); e.lbSay = NO_FROM; throw e; }
  return toData(await planFetch('GET', '/plan/loads?from=' + from));
}
// one act = one write. «στον πίνακα» / «εκτός πίνακα» (T:<order>) go to /plan/loads/send (121); the loads (F:<frame>) and
// «δεν υπάρχουν» (G:<point>) to /plan/loads/apply (123). Each carries what he saw (expect), so a change by someone else in
// the meantime is refused (board_changed), never overwritten. Whatever the answer, the board is read again at once: the
// base, not the screen, is the truth.
// writes reach the base one after another, in the order he made them: an undo made before its act was answered must not
// arrive first (the base would refuse it as «changed by another» for his own work, and the act would then land after it)
let writing = Promise.resolve();
const SIDE_OF = { A: 'ANODOS', K: 'KATHODOS' };
const NOT_FIRST = 'Το φορτίο δεν γράφτηκε πρώτο, άρα ούτε αυτή η αλλαγή του.';
// 127: the words of a cancelled local loading when the labels (core/wn5-labels.js) are not loaded - never silent
const LOCAL_OFF = 'Οι φορτώσεις με τοπικό αυτού του φορτίου ακυρώθηκαν.';
// 131: the words of the list when the labels are not loaded, and what is said when the sheet was closed before he answered
const PALLETS_BACK = 'Επιβεβαιωμένη γραμμή παλετών αντιλογίζεται.';
const closedUnasked = function (label) { return 'Δεν γράφτηκε: ' + (label || 'μια κίνηση του πίνακα') + '. Αντιλογίζει επιβεβαιωμένες παλέτες και ο πίνακας έκλεισε πριν την επιβεβαιώσεις. Μαζί της γύρισαν και όσες έκανες μετά στο ίδιο φορτίο.'; };
// 131: what the base writes is whole pallets, 1 to 99 a line. An order may hold another number (its form takes «10,5» or 120), so a drag
// or «δεν υπάρχουν» can carry one here: said with its cause, never sent to come back as «refresh the page»
const NOT_WHOLE = 'Στα «Φορτία» οι παλέτες είναι ακέραιες, από 1 έως 99 σε κάθε γραμμή. Διόρθωσε πρώτα τις παλέτες στην παραγγελία.';
function notWhole(n) { return n !== Math.round(n); }
const INTL_TOLD = 'Ενημερώθηκε ο υπεύθυνος διεθνών για όσες δεν υπάρχουν. Την παραγγελία τη διορθώνει εκείνος.';
const INTL_FOUND = 'Ενημερώθηκε ο υπεύθυνος διεθνών ότι βρέθηκαν τελικά.';
// an act the sheet cannot send at all (a bug, not a rule): never the free-line words, which would name the wrong cause
const NOT_HERE = 'Αυτή η κίνηση δεν γράφεται από τον πίνακα. Πες το στον Δημήτρη.';
// a new load whose answer was lost: it goes back on the screen (with every act built on it) and the read that follows
// shows the load if the base made it. Kept on the screen it would stand next to the base's copy as a second load
const MAYBE_NEW = 'Δεν ήρθε απάντηση από τη βάση για το νέο φορτίο: αν γράφτηκε, φαίνεται μόλις ο πίνακας ξαναδιαβάσει.';
// the same for a new line without an order (126): kept on the screen it would stand next to the base's copy as a second line
const MAYBE_FREE = 'Δεν ήρθε απάντηση από τη βάση για τη γραμμή χωρίς παραγγελία: αν γράφτηκε, φαίνεται μόλις ο πίνακας ξαναδιαβάσει.';
// which load of the base each frame is (<rt_id>:<side>). A frame he empties is gone from the engine before its write is made,
// so its id is remembered from every drawing; a load the base made for him is learned from its answer. Both belong to one
// opening of the sheet: the engine makes its ids afresh at every load
let seen = { ui: null, db: {} };
function seeDb(E) { if (seen.ui !== E.ui) seen = { ui: E.ui, db: {} }; E.S.frames.forEach(function (f) { if (f.db) seen.db[f.id] = f.db; }); }
// a frame's fact → the state the base keeps of a load. A line of an order is fixed now, by its point; a line without an
// order (126) stays {free: key} until the act's turn (freeLines): its point may be made by an earlier act still on its way.
// undefined = a line that cannot be written at all (why: NOT_YET / NO_PLACE)
function loadState(E, v) {
  if (v === null) return null;
  const x = JSON.parse(v), lines = [];
  for (const it of x[2]) {
    if (it.free) {
      if (E.ui.fdb[it.key] == null && it.loc == null) return { why: NO_PLACE };
      lines.push({ key: it.key, loc: it.loc == null ? null : it.loc, pallets: it.n, hour: it.h || null });
      continue;
    }
    const q = E.find(it.ship);
    if (!q || q.s.db == null) return { why: NOT_YET };
    lines.push({ shipment_id: q.s.db, pallets: it.n, hour: it.h || null });
  }
  return { day: x[1], lines: lines, local: !!x[3] };
}
// at the act's turn: a free line the base already holds is its point; one it does not hold is made (`set` only). In
// `expect` a line the base does not hold was made by an act that did not get written: this act cannot be either
function freeLines(st, fdb, side) {
  if (!st) return st;
  return { day: st.day, lines: st.lines.map(function (l) {
    if (l.key == null) return l;
    const db = fdb ? fdb[l.key] : null;
    if (db != null) return { shipment_id: db, pallets: l.pallets, hour: l.hour };
    if (side === 'b' || l.loc == null) { const e = new Error(NOT_FIRST_LINE); e.lbQuiet = true; throw e; }
    return { free: l.key, location_id: l.loc, pallets: l.pallets, hour: l.hour };
  }), local: st.local };
}
function freeKeys(st) { const a = []; (st ? st.lines : []).forEach(function (l) { if (l.key != null) a.push(l.key); }); return a; }
function writeBase(p, done) {
  const E = ctl && ctl.E, keys = Object.keys(p.a);
  if (!E || !keys.length) { done(false, NOT_HERE); return; }
  const ts = keys.filter(function (k) { return k.charAt(0) === 'T'; });
  if (ts.length && ts.length !== keys.length) { console.error('[WN5Loads] an act mixes send and loads', keys); done(false, NOT_HERE); return; }
  // what goes is fixed now, as he made it: when its turn comes the sheet may have been opened again, and the board's ids are
  // made afresh at every load, so an id read then could name another order
  if (ts.length) {
    const bodies = [];
    for (const k of keys) {
      const o = E.order(k.slice(2));
      if (!o || !o.db) { done(false, NOT_YET); return; }
      const body = o.db.order_id != null ? { order_id: o.db.order_id } : { nat_order_id: o.db.nat_order_id };
      body.sent = p.a[k] === '1'; body.expect = p.b[k] === '1'; bodies.push(body);
    }
    queue(p, done, E, async function () { for (const body of bodies) await planFetch('POST', '/plan/loads/send', { body: body }); });
    return;
  }
  seeDb(E);
  const my = E.ui, gone = [], loads = [];
  for (const k of keys) {
    const id = k.slice(2);
    if (k.charAt(0) === 'G') {
      const q = E.find(id);
      if (!q || q.s.db == null) { done(false, NOT_YET); return; }
      if (p.a[k] != null && notWhole(+p.a[k])) { done(false, NOT_WHOLE); return; }
      gone.push(['gone:' + q.s.db, p.b[k] == null ? null : +p.b[k], p.a[k] == null ? null : +p.a[k]]);
      continue;
    }
    const b = loadState(E, p.b[k]), a = loadState(E, p.a[k]);
    if (b && b.why) { done(false, b.why); return; }
    if (a && a.why) { done(false, a.why); return; }
    if (a && a.lines.some(function (l) { return notWhole(l.pallets) || l.pallets < 1 || l.pallets > 99; })) { done(false, NOT_WHOLE); return; }
    const kind = JSON.parse(p.a[k] || p.b[k])[0], f = E.frame(id);
    // a frame still on the screen speaks for itself: without a db it is a load being made (its id comes from that answer, at
    // this act's turn). Only a frame this act removed is named from memory: a remembered id of a frame recreated by a step
    // back would name a load the base already took apart
    loads.push({ fid: id, side: SIDE_OF[kind], db: f ? (f.db || null) : (seen.db[id] || null), b: b, a: a });
  }
  queue(p, done, E, async function () {
    // the body is made at its turn: a load his previous write created has its id from that answer only now
    // request_id is planFetch's to put in the body (decision 44: a lost answer sent again returns the first one)
    const body = { expect: {}, set: {} }, made = {}, dropped = [], fdb = E.ui === my ? E.ui.fdb : null, was = {}, still = {};
    let n = 0;
    gone.forEach(function (g) { body.expect[g[0]] = g[1]; body.set[g[0]] = g[2]; });
    loads.forEach(function (l) { freeKeys(l.b).forEach(function (k) { was[k] = 1; }); freeKeys(l.a).forEach(function (k) { still[k] = 1; }); });
    for (const l of loads) {
      const db = l.db || (seen.ui === my ? seen.db[l.fid] : null);
      let key;
      if (l.b === null) { key = 'load:new' + (++n) + ':' + l.side; made[key] = l.fid; }
      else if (db) key = 'load:' + db;
      else { const e = new Error(NOT_FIRST); e.lbQuiet = true; throw e; }
      body.expect[key] = freeLines(l.b, fdb, 'b'); body.set[key] = freeLines(l.a, fdb, 'a');
      if (l.a === null && l.b !== null) dropped.push(l.fid);
    }
    try {
      // one id per act (PlanApi.slot: crypto.randomUUID, or a loud client_no_uuid), the same on a re-send after login (F36)
      let ans;
      try { ans = await planFetch('POST', '/plan/loads/apply', { body: body, requestId: PlanApi.slot().id }); }
      catch (err) {
        if (!err || err.kind !== 'need_token') throw err;
        // 131 (073, D-8): the act takes back pallets someone has confirmed, and the base wrote nothing. Its dry run gives the list and
        // the token; with his yes the same act goes again, as a new request (the first one left no trace)
        const dry = await planFetch('POST', '/plan/loads/apply', { body: body, dry: true });
        // needs_confirm false: what was confirmed is not any more, so there is nothing to ask
        if (dry.needs_confirm && !(await confirmed(my, p.l, dry.consequences))) { const e = new Error(''); e.lbQuiet = true; throw e; }
        ans = await planFetch('POST', '/plan/loads/apply', { body: Object.assign({}, body, { confirm_token: dry.confirm_token }), requestId: PlanApi.slot().id });
      }
      // E7 (owner 5/12): «δεν υπάρχουν» on a point of an international order went to its dispatcher as a notice; he corrects the order.
      // ids.told_intl (125, [{id, gone}]) holds only those: notice_ids also carries the act's other notices (a load's new day). gone false =
      // the notice that cancels («υπάρχουν τελικά», or a step back of a strike), said as what it is
      const told = (ans && ans.ids && Array.isArray(ans.ids.told_intl)) ? ans.ids.told_intl : [];
      if (told.length) { const still = told.some(function (x) { return x && x.gone; }); E.external(function () { E.ui.alerts.push(still ? INTL_TOLD : INTL_FOUND); }); }
      // 127 (owner 6/12): «Τοπικό» taken off, a point that left a local load, or a local load taken apart cancels its local
      // loadings in the same act; a ΤΟΠΙΚΟ line with an amount goes to review. Said on the sheet, never silent (principle 1)
      const lw = (ans && Array.isArray(ans.warnings) ? ans.warnings : []).filter(function (w) { return w && (w.code === 'board_local_off' || w.code === 'local_payroll_review'); });
      if (lw.length) E.external(function () { lw.forEach(function (w) { E.ui.alerts.push(typeof WN5Lab !== 'undefined' ? WN5Lab.warningLine(w).text : LOCAL_OFF); }); });
      const nw = (ans && ans.ids && ans.ids.new) || {};
      Object.keys(made).forEach(function (key) {
        if (nw[key] == null || seen.ui !== my) return;
        const db = nw[key] + ':' + key.split(':')[2], f = E.frame(made[key]);
        seen.db[made[key]] = db; if (f && !f.db) f.db = db;
      });
      // a load the base took apart has no id any more: a step back makes a new one
      if (seen.ui === my) dropped.forEach(function (fid) { delete seen.db[fid]; });
      // 126: the points the base made for the free lines of this act (ids.free {"x<k>": point}); a free line this act took off
      // every load is a point the base deleted (or one that is now an order's, tied), so a step back makes it anew
      if (E.ui === my) {
        const fr = (ans && ans.ids && ans.ids.free) || {};
        Object.keys(fr).forEach(function (k) { if (still[k]) E.ui.fdb[k] = fr[k]; });
        Object.keys(was).forEach(function (k) { if (!still[k]) delete E.ui.fdb[k]; });
      }
    } catch (err) {
      // a removal that may have happened: its id is not trusted any more (the read puts back whatever still exists)
      if (err && err.maybeSaved && seen.ui === my) dropped.forEach(function (fid) { delete seen.db[fid]; });
      if (err && err.maybeSaved && Object.keys(made).length) { const e = new Error(MAYBE_NEW); e.lbQuiet = true; throw e; }
      if (err && err.maybeSaved && Object.keys(still).some(function (k) { return !(fdb && fdb[k] != null); })) { const e = new Error(MAYBE_FREE); e.lbQuiet = true; throw e; }
      throw err;
    }
  });
}
// the question, put when his hands are free (like any change from outside, E11): the writes after this one wait for the answer.
// true = yes. A sheet closed before the answer is a no, also when it was opened again since (`my`: the opening the act was made in; the
// new one shows the base, without the act), and it is said where he is now (principle 1)
async function confirmed(my, label, list) {
  const here = function () { return ctl.E.S.open && ctl.E.ui === my; };
  while (here() && ctl.busy()) await new Promise(function (r) { setTimeout(r, 120); });
  const yes = here() ? await ctl.ask(label, list) : null;
  if (yes !== null && here()) return yes;
  if (typeof toast === 'function') toast(closedUnasked(label), 'error');
  return false;
}
function queue(p, done, E, run) {
  writing = writing.then(async function () {
    // an act the base already refused through an earlier one (back() marked it), or a step of one: nothing to send
    if (p.dead || (p.src && p.src.dead)) { done(false); return; }
    try {
      await run();
      done(true);
    } catch (err) {
      if (err && err.lbQuiet) { done(false, err.message); return; }
      // a «no» the Worker meant (board_changed, a role) is said on the sheet, not an app error; planFetch logs the rest
      if (!(typeof PlanApi !== 'undefined' && PlanApi.isDesigned(err))) console.error('[WN5Loads] write', err);
      // no answer, or one that may follow a COMMIT: «not written» could be false. The act stays as he made it, the board says it is
      // checking, and the read that follows (wrote) shows what the base kept
      if (err && err.maybeSaved) { done(true); E.external(function () { E.ui.alerts.push(UNSURE); }); return; }
      done(false, err && err.message ? String(err.message) : '');
    } finally { wrote(); }
  }).catch(function (err) { console.error('[WN5Loads] write', err); });      // a chain that rejected would drop every later write in silence
}
/* 126 (wave 4): the place of a line without an order is a place of the catalogue (PlanIds, GET /plan/lookups), named as he
   types it: case, accents and spaces do not count. Never guessed: none, two, or the hub is refused, and said */
function normPlace(x) { return String(x == null ? '' : x).replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim().toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''); }
function placeList() { if (typeof PlanIds === 'undefined') return []; try { const hub = PlanIds.hub(); return PlanIds.list('location').filter(function (x) { return x.id !== hub && x.active !== false; }); } catch (_) { return []; } }
function placeFind(text) {
  const all = placeList(); if (!all.length) return { why: 'Οι τοποθεσίες δεν φόρτωσαν: η γραμμή δεν μπήκε. Δοκίμασε ξανά σε λίγο.' };
  const want = normPlace(text), hit = all.filter(function (x) { return normPlace(x.label) === want; });
  if (hit.length === 1) return { loc: hit[0].id, name: hit[0].label };
  let hub = null; try { hub = PlanIds.place(PlanIds.hub()); } catch (_) { hub = null; }
  if (hub && normPlace(hub.name) === want) return { why: 'Η Βέροια είναι ο κόμβος: γράψε το άλλο άκρο.' };
  // two places of one name (6/12: 37 names in the catalogue, 30 of them the same address too): the list cannot tell them
  // apart either, so «pick from the list» would be a dead end; the base needs one of them gone, and that is said
  return { why: hit.length ? 'Η τοποθεσία «' + String(text).trim() + '» υπάρχει ' + (hit.length === 2 ? 'δύο' : hit.length) + ' φορές στις Τοποθεσίες: η γραμμή δεν μπαίνει ώσπου να μείνει μία. Πες το στον Δημήτρη.' : 'Η τοποθεσία «' + String(text).trim() + '» δεν είναι στις Τοποθεσίες: διάλεξε από τη λίστα.' };
}
// the order of a line is made in the national order form (WN5Form.openOrder), filled with the line; the board learns its id
function newOrderForm(o) {
  if (typeof WN5Form === 'undefined' || typeof WN5Form.openOrder !== 'function') return Promise.resolve(false);
  return WN5Form.openOrder({ side: o.side, day: o.day, place: o.loc != null ? { location_id: o.loc } : null, pallets: o.pallets, onSaved: o.onSaved, onClose: o.onClose });
}
function sendOrder(natId) { return planFetch('POST', '/plan/loads/send', { body: { nat_order_id: natId, sent: true, expect: false } }); }
const REAL = { load: readBase, write: writeBase, place: placeFind, places: placeList, newOrder: newOrderForm, sendOrder: sendOrder };

// E11 (owner 5/12): read again every 30″ and after each of his own writes. What comes is laid over the sheet by the
// engine, which waits while he carries or types. A read that started before a write answered is thrown away (it may
// not have the write yet) and made again.
let timer = null, reading = false, again = false, gen = 0, stale = false;
function reread() {
  if (!ctl || !ctl.E.S.open) return;
  if (reading) { again = true; return; }
  const g = gen; reading = true;
  adapter().load().then(function (d) {
    if (!ctl || !ctl.E.S.open) return;
    if (g !== gen) { again = true; return; }
    const E = ctl.E;
    // the notice that the board was not refreshing goes as soon as a read works again: left there it would be the stale thing
    if (stale) { stale = false; E.external(function () { const i = E.ui.alerts.indexOf(STALE); if (i >= 0) E.ui.alerts.splice(i, 1); }); }
    E.sync(d); otherSay(d);
  }).catch(function (err) {
    console.error('[WN5Loads] reread', err);
    // said once, not every 30″, and said again only after a read that worked (principle 1, without a flood); through external, like any
    // change from outside, so it never redraws under his hand (E11)
    if (!stale && ctl) { stale = true; const E = ctl.E; E.external(function () { E.ui.alerts.push(STALE); }); }
  }).finally(function () { reading = false; if (again) { again = false; reread(); } });
}
function wrote() { gen++; reread(); }
let otherSaid = false;
function otherSay(d) {
  if (!d || !(d.other > 0) || otherSaid || !ctl) return; otherSaid = true; const E = ctl.E;
  const many = d.otherLoads > 1;
  E.external(function () { E.ui.alerts.push((many ? d.otherLoads + ' φορτία του πίνακα έχουν' : 'Ένα φορτίο του πίνακα έχει') + ' και ' + LoadBoard.pals(d.other)
    + ' της άλλης πλευράς, που ο πίνακας δεν δείχνει. Δες ' + (many ? 'τα' : 'το') + ' στο Εβδομαδιαίο.'); });
}
function startPoll() { stopPoll(); timer = setInterval(function () { if (!ctl || !ctl.E.S.open) { stopPoll(); return; } if (!document.hidden) reread(); }, 30000); }
function stopPoll() { if (timer) clearInterval(timer); timer = null; }

function mount() {
  host = document.createElement('div'); host.id = 'wn5-loads'; host.hidden = true;
  // over the app's own sheets and menus; the prototype's .ov fills it
  host.style.cssText = 'position:fixed;inset:0;z-index:9000';
  const SR = host.attachShadow({ mode: 'open' });
  SR.innerHTML = '<style>' + CSS + '</style>' + HTML;
  const ROOT = SR.querySelector('.lbw');
  document.body.appendChild(host);
  var $ = function (s, r) { return (r || SR).querySelector(s); }, $$ = function (s, r) { return [].slice.call((r || SR).querySelectorAll(s)); };
  const E = LoadBoard.create({
    cap: typeof WN5L !== 'undefined' && WN5L.CAP ? WN5L.CAP : 33,
    render: function () { seeDb(E); render(); }, redraw: function () { redraw(); }, busy: function () { return busy(); }, status: function () { status(); },
    // the ids a load of the base had on this screen: one that came back after a refused write is known again by them
    was: function (key) { return seen.ui === E.ui ? Object.keys(seen.db).filter(function (id) { return seen.db[id] === key; }) : []; },
    write: function (p, done) { setTimeout(status, cfg.sayAfter + 10);
      try { adapter().write(p, done); } catch (err) { console.error('[WN5Loads] write', err); done(false); } },
    // an act that threw is a bug: it went back, and it is said, never swallowed (principle 1)
    error: function (err) { console.error('[WN5Loads] act', err); E.say('Κάτι δεν πήγε καλά και η κίνηση πήρε πίσω. Πες το στον Δημήτρη.'); }
  });
  const { find, order, placed, goneOf, rest, frame, keyOf, item, total, check, overs, mine, nameOf, placeOf, hint, untouched, say, put, moveItem, setQty, setDay, setLocal, setHour, addFreeDay, addFree, loose, cands, linkFree, orderFromFree, locals, asks, showF, showO, showS, stays, inStock, awayAsks, gone, send, unsend, strike, unstrike, sheet, undo, redo, flushExt, extChange, extDelete, extTruck, extArrive, shown, inkIds, selIds, dayList, calDays, waits, byDay } = E;
  function status() { var el = $('#wr'); if (el) el.textContent = E.ui.pending.some(function (p) { return Date.now() - p.t0 >= cfg.sayAfter; }) ? 'Γράφεται…' : ''; }
  function busy() { return !!(carry || down || edit || kb || lk || formFor || cf); }
  /* 131: the list of confirmed pallets an act takes back, and his yes. Resolves true, false («Άκυρο», Escape) or null (the sheet was closed) */
  var cf = null;
  function ask(label, list) { return new Promise(function (resolve) {
    var el = document.createElement('dialog'); el.className = 'cf'; el.setAttribute('aria-labelledby', 'lbcf');
    el.innerHTML = '<h1 id="lbcf">Επιβεβαιωμένες παλέτες</h1><p>' + (label ? esc(label) + '. ' : '') + 'Η κίνηση αντιλογίζει παλέτες που έχουν ήδη επιβεβαιωθεί:</p><ul>'
      + (Array.isArray(list) ? list : []).map(function (c) { return '<li>' + esc(typeof WN5Lab !== 'undefined' ? WN5Lab.consequenceLine(c).text : PALLETS_BACK) + '</li>'; }).join('')
      + '</ul><form method="dialog"><button value="no" autofocus>Άκυρο</button><button value="yes" class="go">Επιβεβαίωση</button></form>';
    // its keys and presses are its own: the sheet under it must not move
    ['keydown', 'pointerdown', 'click'].forEach(function (t) { el.addEventListener(t, function (e) { e.stopPropagation(); }); });
    function end(v) { if (!cf) return; cf = null; el.remove(); flushExt(); resolve(v); }
    el.addEventListener('close', function () { end(el.returnValue === 'yes'); });
    tip(null); ROOT.appendChild(el); cf = { end: end }; el.showModal(); }); }
  /* ================= drawing ================= */
  function vars(o) { return '--c:' + PAL[o.col]; }
  function bang(t, ack) { return '<em class="nt"' + (ack ? ' data-ack="' + ack + '"' : '') + ' data-tip="' + esc(t) + '" title="" role="img" aria-label="' + esc(t) + '">!</em>'; }
  /* 125 (E6): what the international desk changed in this point, in plain words, until he marks it seen (it is then marked in the base); the order
     named once, through PlainRef with the end of its reference last (E10, coordinator 6/12 (a)) */
  function noteBang(o, s) { var ns = E.notesOf(s); if (!ns.length) return ''; var nm = o && o.db && o.db.name; var t = (nm ? nm + '. ' : '') + ns.map(function (n) { return LoadBoard.noteSay(n); }).join(' ') + ' Κλικ: το είδα.';
    return '<em class="nt" data-notes="' + s.id + '" data-tip="' + esc(t) + '" title="" role="img" aria-label="' + esc(t) + '">!</em>'; }
  /* a line on the left. The number is what still waits: «26» all of it, «10/15» part of it, and when nothing waits the line is faint and says what was loaded
     (with what the order said struck out, if he marked that some of it does not exist). An order that changed under him carries the «!» until he has dealt with it */
  function rowL(o, s) { var g = goneOf(s), r = rest(s.id), done = r === 0, over = r < 0, late = r > 0 && o.day < E.ui.today, part = !done && r !== s.n, p = placed(s.id);
    var tip = s.place + ' · -' + o.ref + ' · ' + (over ? 'τα φορτία έχουν ' + p + ', η παραγγελία λέει ' + s.n + ': ' + (-r) + ' παραπάνω' : done ? (p ? pals(p) + ', όλες σε φορτίο' : 'καμία παλέτα σε φορτίο') : r + (part ? ' από ' + s.n : '') + ' παλέτες περιμένουν')
      + (s.from ? ' · παραλαβή από ' + s.from : '') + (g ? ' · ' + g + ' δεν υπάρχουν' : '') + (s.was ? ' · η παραγγελία άλλαξε, ήταν ' + s.was : '') + (late ? ' · περιμένει από ' + dShort(o.day) : '');
    return '<div class="row' + (done ? ' done' : '') + (over ? ' over' : '') + (E.ui.sel[s.id] ? ' sel' : '') + (E.ui.cur === s.id ? ' cur' : '') + (done && E.V.prevDone[s.id] === false && !E.V.quiet ? ' just' : '')
      + '" style="' + vars(o) + '" data-ship="' + s.id + '" title="' + esc(tip) + '">'
      + '<span class="pl"><span class="nm">' + esc(s.place) + '</span>' + (s.from ? '<small>από ' + esc(s.from) + '</small>' : '') + '</span>'
      + (E.notesOf(s).length ? noteBang(o, s) : s.was && E.ui.ack[s.id] !== s.n ? bang('Η παραγγελία άλλαξε: έλεγε ' + (E.ui.ack[s.id] != null ? E.ui.ack[s.id] : s.was) + ', τώρα λέει ' + s.n + '.' + (over ? ' Τα φορτία έχουν ' + (-r) + ' παραπάνω.' : '') + (g ? ' ' + g + ' δεν υπάρχουν.' : '') + ' Κλικ: το είδα.', s.id) : '')
      + '<span class="n"><b>' + (done ? s.n - g : over ? '−' + (-r) : r) + '</b><small>' + (done ? (g ? '<s>' + s.n + '</s>' : '') : part ? '/' + s.n : '') + '</small></span>'
      + (r > 0 ? '<span class="x" data-x="1" title="Δεν υπάρχουν">⊘</span>' : s.gone ? '<span class="x" data-x="1" data-un="1" title="Υπάρχουν τελικά">↺</span>' : '') + '</div>'; }
  /* the hour of a stop: there when he wrote one; otherwise a small clock that shows only while the pointer is on the line, and takes no room in it */
  function hourIn(f, it) { return it.h ? '<span class="hr" data-hour="1" title="" data-tip="Ώρα, σημείωση. Κλικ για αλλαγή.">' + esc(it.h) + '</span>' : ''; }      /* with the name: beside it, and under it when the line has no room (the name is never squeezed) */
  function hourOut(f, it) { var m = hint(f, it); return it.h ? '' : '<span class="hr none" data-hour="1" title="" data-tip="' + esc('Ώρα, αν θέλεις.' + (m ? ' Την προηγούμενη φορά εδώ: ' + m + '.' : '')) + '"><i>' + IC.clock + '</i></span>'; }
  /* a line of a frame: what that load holds of the shipment, as he writes it in his sheet */
  function rowF(o, s, it, f) { var r = rest(s.id), early = s.arr && f.day < s.arr, held = f.day !== o.day;
    if (o.del) return '<div class="row lost" data-ship="' + s.id + '" data-frame="' + f.id + '" title="' + esc(s.place + ' · ' + pals(it.n) + ' · η παραγγελία ' + o.full + ' σβήστηκε') + '"><i class="mk"></i><span class="pl"><span class="nm">' + esc(s.place) + '</span>' + hourIn(f, it) + '</span>' + hourOut(f, it)
      + bang('Η παραγγελία ' + o.full + ' σβήστηκε. Οι παλέτες μένουν εδώ: βγάλε τη γραμμή με το ×, ή άφησέ τη ώσπου να ξαναπεραστεί η παραγγελία.') + '<span class="rf">-' + esc(o.ref) + '</span><span class="n"><b>' + it.n + '</b></span><span class="x" data-x="1" title="Σβήσιμο">×</span></div>';
    var tip = s.place + ' · -' + o.ref + ' · ' + pals(it.n) + ' σε αυτό το φορτίο' + (it.n < s.n ? ', από ' + s.n : '') + (s.from ? ' · παραλαβή από ' + s.from : '')
      + (r < 0 ? ' · τα φορτία έχουν ' + (-r) + ' παραπάνω από όσες λέει τώρα η παραγγελία (' + s.n + ')' : '') + (held ? ' · ήταν για ' + dShort(o.day) : '') + (early ? ' · φτάνει ' + dShort(s.arr) + ', μετά από αυτό το φορτίο' : '');
    return '<div class="row' + (r < 0 ? ' over' : '') + (E.V.fresh1[f.id + '|' + s.id] && !E.V.quiet ? ' in' : '') + '" style="' + vars(o) + '" data-ship="' + s.id + '" data-frame="' + f.id + '" title="' + esc(tip) + '">'
      + '<i class="mk"></i><span class="pl"><span class="nm">' + esc(s.place) + '</span>' + hourIn(f, it) + (s.from ? '<small>από ' + esc(s.from) + '</small>' : '')
      + '</span>' + hourOut(f, it)
      + (E.notesOf(s).length ? noteBang(o, s) : early ? bang('Φτάνει στον κόμβο ' + dLong(s.arr) + ', μετά από αυτό το φορτίο.') : r < 0 ? bang('Η παραγγελία λέει τώρα ' + s.n + ': τα φορτία έχουν ' + (-r) + ' παραπάνω.') : '')
      + '<span class="rf">-' + esc(o.ref) + '</span><span class="n"><b>' + it.n + '</b></span><span class="x" data-x="1" title="Πίσω">×</span></div>'; }
  function freeHTML(it, f) { var c = cands(f.id, it.key)[0], near = c && !c.same ? ' Αριστερά περιμένει το -' + c.o.ref + ' για το ίδιο σημείο.' : '';
    return '<div class="row free' + (formFor && formFor.key === it.key ? ' pending' : '') + '" data-ship="' + it.key + '" data-frame="' + f.id + '" title="' + esc(it.place + ' · ' + pals(it.n) + ' · χωρίς παραγγελία ακόμη') + '"><i class="mk"></i><span class="pl"><span class="nm">' + esc(it.place) + '</span>' + hourIn(f, it) + '</span>' + hourOut(f, it) + bang('Χωρίς παραγγελία ακόμη.' + near + ' Κλικ: δέσε τη με παραγγελία, ή κάνε τη παραγγελία.') + '<span class="rf" title="" data-tip="Δέσε τη με παραγγελία, ή κάνε τη παραγγελία.">—</span><span class="n"><b>' + it.n + '</b></span><span class="x" data-x="1" title="Σβήσιμο">×</span></div>'; }
  function render() { if (tipEl) tipEl.hidden = true; var k = E.S.kind, bad = check().length, keepL = $('#left').scrollTop, keepR = $('#right').scrollTop, ink = inkIds(), nowDone = {};
    Object.keys(E.ui.sel).forEach(function (id) { if (!find(id) || rest(id) <= 0) delete E.ui.sel[id]; }); if (E.ui.cur && ink.indexOf(E.ui.cur) < 0) E.ui.cur = null;
    var sel = selIds(), pick = kb ? kb.ids : sel, sum = pick.reduce(function (a, id) { return a + Math.max(0, rest(id)); }, 0);
    host.hidden = !E.S.open;
    $('#ph').innerHTML = '<h2>Φορτία</h2><div class="tabs" role="tablist">'
      + '<button role="tab" data-kind="A" class="' + (k === 'A' ? 'on' : '') + '" title="Παλέτες που δεν μπήκαν ακόμη σε φορτίο">Άνοδος <b>' + waits('A') + '</b></button>'
      + '<button role="tab" data-kind="K" class="' + (k === 'K' ? 'on' : '') + '" title="Παλέτες που δεν μπήκαν ακόμη σε φορτίο">Κάθοδος <b>' + waits('K') + '</b></button></div>'
      + (bad ? '<span class="bad">Οι παλέτες δεν συμφωνούν</span>' : '')
      + (pick.length ? '<span class="selp" title="Όσα έχεις επιλέξει"><span><b>' + sum + '</b> ' + (sum === 1 ? 'παλέτα' : 'παλέτες') + ' · ' + pick.length + (pick.length === 1 ? ' γραμμή' : ' γραμμές') + '</span>' + (kb ? '<kbd>← →</kbd><kbd>Enter</kbd>' : '') + '<button data-unsel="1" aria-label="Καμία επιλογή">×</button></span>' : '')
      + (gone(k) || E.ui.past ? '<button class="lchip' + (E.ui.past ? ' on' : '') + '" data-past="1" aria-pressed="' + (E.ui.past ? 'true' : 'false') + '" title="Φορτία και παραγγελίες που η ημέρα τους πέρασε">Περασμένα' + (Math.floor(gone(k)) ? ' <b>' + Math.floor(gone(k)) + '</b>' : '') + (awayAsks(k) ? ' ' + bang('Κάτι εκεί θέλει ακόμη κάτι από σένα: γραμμή χωρίς παραγγελία, ή αλλαγή παραγγελίας που δεν έχεις δει.') : '') + '</button>' : '')
      + (locals().length ? '<span class="lwrap"><button class="lchip' + (E.ui.locOpen ? ' on' : '') + '" data-locals="1" aria-expanded="' + (E.ui.locOpen ? 'true' : 'false') + '" title="Τα τοπικά που δεν έχουν γίνει ακόμη">Τοπικά <b>' + locals().length + '</b></button>'
        + (E.ui.locOpen ? '<div class="lpop" role="list">' + locals().map(function (f) { var pl = []; f.items.forEach(function (it) { var p = it.free ? it.place : find(it.ship).s.place; if (pl.indexOf(p) < 0) pl.push(p); });
            return '<div class="lrow" role="listitem" data-goto="' + f.id + '" title="Δείξε το φορτίο"><span>' + dShort(f.day) + '</span><em>' + (f.kind === 'A' ? 'Άνοδος' : 'Κάθοδος') + '</em><span class="pls">' + esc(pl.join(' · ') || '—') + (f.truck ? ' · ' + esc(f.truck[0]) : '') + '</span><b>' + total(f) + '</b></div>'; }).join('') + '</div>' : '') + '</span>' : '')
      + (loose().length ? '<span class="lwrap"><button class="lchip' + (E.ui.noOpen ? ' on' : '') + '" data-noord="1" aria-expanded="' + (E.ui.noOpen ? 'true' : 'false') + '" title="Γραμμές σε φορτία που δεν έχουν παραγγελία: τη θέλουν ως την τιμολόγηση">Χωρίς παραγγελία <b>' + loose().length + '</b></button>'
        + (E.ui.noOpen ? '<div class="lpop" role="list">' + loose().map(function (x) { return '<div class="lrow" role="listitem" data-goto="' + x.f.id + '" title="Δείξε το φορτίο"><span>' + dShort(x.f.day) + '</span><em>' + (x.f.kind === 'A' ? 'Άνοδος' : 'Κάθοδος') + '</em><span class="pls">' + esc(placeOf(x.it)) + (x.it.free ? '' : ' · σβήστηκε το -' + esc(find(x.it.ship).o.ref)) + '</span><b>' + x.it.n + '</b></div>'; }).join('') + '</div>' : '') + '</span>' : '')
      + '<span class="sp"></span><span class="wr" id="wr" role="status"></span>'
      + '<button class="ic" data-undo="1" ' + (E.ui.undo.length ? '' : 'disabled') + ' title="Αναίρεση" aria-label="Αναίρεση">' + IC.undo + '</button>'
      + (E.ui.redo.length ? '<button class="ic redo" data-redo="1" title="Ξανά" aria-label="Ξανά">' + IC.undo + '</button>' : '')
      + '<button class="ic" data-close="1" title="Κλείσιμο" aria-label="Κλείσιμο">' + IC.x + '</button>';
    /* left: day, then each load of that day with its shipments. Nothing ever leaves this list */
    var lh = '', last = null;
    var outs = E.S.orders.filter(function (o) { return o.kind === k && !o.sent && !o.del; }).sort(byDay);
    if (outs.length) { lh += '<button class="outh' + (E.ui.outOpen ? ' on' : '') + '" data-out="1" title="Παραγγελίες που δεν έχουν σταλεί στον πίνακα">Εκτός πίνακα <b>' + outs.length + '</b><svg viewBox="0 0 12 12"><path d="M3 4.5l3 3 3-3"/></svg></button>';
      if (E.ui.outOpen) lh += '<div class="outs">' + outs.map(function (o) { var tot = o.ships.reduce(function (a, s) { return a + s.n; }, 0);
        return '<div class="orow" data-send="' + o.id + '" title="' + esc('Στον πίνακα · παραγγελία ' + o.full) + '"><span>' + dShort(o.day) + '</span><b>-' + esc(o.ref) + '</b><span class="pls">' + esc(o.ships.map(function (s) { return s.place; }).join(' · ')) + '</span><span>' + tot + '</span><i>+</i></div>'; }).join('') + '</div>'; }
    /* first the stock, then a card per day; in it every load of that day, with one spine in its colour along its lines */
    E.S.orders.forEach(function (o) { o.ships.forEach(function (s) { nowDone[s.id] = rest(s.id) === 0; if (o.sent && !o.del && o.day < E.ui.today && rest(s.id) > 0) E.ui.stk[s.id] = E.ui.today; }); });
    function ordHTML(o, stock) { var tot = 0, rem = 0; o.ships.forEach(function (s) { tot += s.n; rem += Math.max(0, rest(s.id)); });
      return '<div class="ord' + (rem === 0 ? ' done' : '') + '" style="' + vars(o) + '"><div class="oh' + (rem === 0 ? ' done' : '') + '" data-order="' + o.id + '" title="' + esc('Παραγγελία ' + o.full + ': ' + pals(tot) + (rem < tot ? ', περιμένουν ' + rem : '')) + '"><span class="ref">' + (o.full.length > 4 ? '<i>' + esc(o.full.slice(0, -4)) + '</i>' : '') + esc(o.ref) + '</span>'
        + (stock ? '<span class="since" title="' + esc('Ήταν για ' + dLong(o.day)) + '">' + dShort(o.day) + '</span>' : '') + '<span class="sp"></span>'
        + '<span class="ot">' + (rem > 0 && rem < tot ? rem + '/' + tot : tot) + '</span>' + (untouched(o) ? '<span class="back" data-unsend="' + o.id + '" title="Εκτός πίνακα">×</span>' : '') + '</div>'
        + o.ships.filter(function (s) { return showS(o, s); }).map(function (s) { return rowL(o, s); }).join('') + '</div>'; }
    var all = shown(k), stock = all.filter(inStock), sw = 0;
    if (stock.length) { stock.forEach(function (o) { o.ships.forEach(function (s) { sw += Math.max(0, rest(s.id)); }); });
      lh += '<section class="day stock"><h3 class="dayh"><i class="bx">' + IC.box + '</i><span>Απόθεμα</span><span class="sp"></span><b title="Παλέτες από ημέρες που πέρασαν και δεν μπήκαν σε φορτίο">' + sw + '</b></h3>' + stock.map(function (o) { return ordHTML(o, true); }).join('') + '</section>'; }
    all.forEach(function (o) { if (inStock(o)) return;
      if (o.day !== last) { var w = 0; all.forEach(function (x) { if (x.day === o.day && !inStock(x)) x.ships.forEach(function (s) { w += Math.max(0, rest(s.id)); }); });
        lh += (last ? '</section>' : '') + '<section class="day"><h3 class="dayh' + (o.day < E.ui.today ? ' past' : '') + '"><span>' + dLong(o.day) + '</span><span class="sp"></span><b title="Παλέτες της ημέρας που δεν μπήκαν ακόμη σε φορτίο">' + w + '</b></h3>'; last = o.day; }
      lh += ordHTML(o, false); });
    $('#left').innerHTML = lh + (last ? '</section>' : stock.length ? '' : '<div class="empty">Καμία παραγγελία στον πίνακα.</div>');
    E.V.prevDone = nowDone;
    /* right: day by day. Under each day its frames, and a place to start the next one */
    var rh = '<div class="frames">';
    dayList(k).forEach(function (d) { var fs = E.S.frames.filter(function (f) { return f.kind === k && f.day === d && showF(f); }), sum = fs.reduce(function (a, f) { return a + total(f); }, 0);
      rh += '<div class="rday' + (d < E.ui.today ? ' past' : '') + '" data-day="' + d + '"' + (d < E.ui.today ? ' title="Η ημέρα έχει περάσει"' : '') + '><span>' + dLong(d) + '</span>' + (sum ? '<b title="Παλέτες σε φορτία αυτή την ημέρα">' + sum + '</b>' : '')
        + (fs.length ? '' : '<i class="plus" data-slot="' + d + '" title="Νέο φορτίο ' + dShort(d) + '">+</i>') + '</div>';
      fs.forEach(function (f) { var t = total(f), days = calDays(k, f.day);
        rh += '<div class="frame" data-frame="' + f.id + '"><div class="fh"><select class="date" data-date="' + f.id + '" aria-label="Ημέρα φορτίου" title="Ημέρα φορτίου">'
          + days.map(function (x) { return '<option value="' + x + '"' + (x === f.day ? ' selected' : '') + '>' + dShort(x) + '</option>'; }).join('') + '</select>'
          + '<button class="loc' + (f.local ? ' on' : '') + '" data-local="' + f.id + '" aria-pressed="' + (f.local ? 'true' : 'false') + '" title="' + (f.local ? 'Τοπικό φορτίο · κλικ για να μην είναι' : 'Να πάει σε τοπικό') + '">Τοπικό</button>'
          + '<button class="cp" data-copy="' + f.id + '" title="Αντιγραφή για τον οδηγό και τη ράμπα" aria-label="Αντιγραφή φορτίου"><svg viewBox="0 0 14 14"><rect x="4.5" y="4.5" width="7" height="7" rx="1.5"/><path d="M9.5 4.5v-1a1.5 1.5 0 00-1.5-1.5H4A1.5 1.5 0 002.5 3.5v4A1.5 1.5 0 004 9h.5"/></svg></button>'
          + '<span class="tot' + (t > E.CAP ? ' over' : '') + '" title="' + (t > E.CAP ? (t - E.CAP) + ' παραπάνω από ' + E.CAP : 'Χωρούν ακόμη ' + (E.CAP - t) + ' (' + E.CAP + ' το φορτηγό)') + '">' + t + (t > E.CAP ? '<small>+' + (t - E.CAP) + '</small>' : '') + '</span></div>'
          + '<div class="cap' + (t > E.CAP ? ' over' : '') + '"><i style="width:' + Math.min(100, Math.round(t / E.CAP * 100)) + '%"></i></div>'
          + (f.truck ? '<div class="plate" title="Φορτηγό από το Εβδομαδιαίο"><i>' + IC.truck + '</i>' + esc(f.truck[0] + ' · ' + f.truck[1]) + '</div>' : '')
          + f.items.map(function (it) { if (it.free) return freeHTML(it, f); var q = find(it.ship); return rowF(q.o, q.s, it, f); }).join('')
          + '<div class="add" data-add="' + f.id + '" title="Γραμμή χωρίς παραγγελία">+</div></div>'; });
      if (fs.length) rh += '<div class="frame new" data-day="' + d + '" data-slot="' + d + '" title="Νέο φορτίο ' + dShort(d) + '">+</div>'; });
    $('#right').innerHTML = rh + '</div>'; E.V.fresh1 = {}; E.V.quiet = false;
    $('#left').scrollTop = keepL; $('#right').scrollTop = keepR;
    renderMsg(); status(); if (carry) relift(); if (kb) markKb(); }
  /* the strip of notices alone: a place he typed that is not in the catalogue is said while his field stays open */
  function renderMsg() {
    var hid = E.ui.allAlerts || E.ui.alerts.length <= 2 ? 0 : E.ui.alerts.length - 2; if (E.ui.alerts.length <= 2) E.ui.allAlerts = false;      /* at most two notices stand on the board; the older ones wait behind one line and none is thrown away */
    $('#msg').innerHTML = E.ui.left.map(function (x) { return '<div class="msg" role="alert"><i></i><span>' + esc(x.text) + '</span><button data-leftread="' + esc(String(x.id)) + '" style="width:auto;padding:0 8px;font-size:12.5px">Το είδα</button></div>'; }).join('') + (hid ? '<div class="msg" role="alert"><i></i><span>Και ' + hid + ' ακόμη</span><button data-allalerts="1" style="width:auto;padding:0 8px;font-size:12.5px">Όλες</button></div>' : '')
      + E.ui.alerts.map(function (a, i) { return i < hid ? '' : '<div class="msg" role="alert"><i></i><span>' + esc(a) + '</span><button data-msgx="' + i + '" aria-label="Κλείσιμο">×</button></div>'; }).join('')
      + (E.ui.msg ? '<div class="msg" role="' + (E.ui.info ? 'status' : 'alert') + '">' + (E.ui.info ? '' : '<i></i>') + '<span>' + esc(E.ui.msg) + '</span><button data-msgx="i" aria-label="Κλείσιμο">×</button></div>' : ''); }
  /* a redraw that he did not ask for (the base said no): what he is typing stays open with what he typed, what he carries stays in his hand */
  function redraw() { closeLk(); var re = edit && edit.snap(); if (edit) { edit.cancel(); edit = null; } render(); if (!re) return;
    if (re.t === 'n' || re.t === 'h') { var row = $('.frame[data-frame="' + re.f + '"] .row[data-ship="' + re.k + '"]'); if (row) { if (re.t === 'n') editN(row, re.v, re.c); else editH(row, re.v, re.c); return; } }
    else { var ad = re.f ? $('[data-add="' + re.f + '"]') : $('[data-slot="' + re.d + '"]'); if (ad) { addLine(ad, re.a, re.b, re.on, re.c); return; } }
    if (E.ui.alerts.length) E.ui.alerts[E.ui.alerts.length - 1] += ' Αυτό που έγραφες δεν μπήκε.'; else say('Αυτό που έγραφες δεν μπήκε.'); render(); }

  /* ================= dragging with the pointer ================= */
  var down = null, carry = null, lastPt = null, raf = 0, kb = null, synth = false;
  var insEl = document.createElement('div'); insEl.className = 'ins'; insEl.hidden = true; ROOT.appendChild(insEl);
  SR.addEventListener('pointerdown', function (e) { if (e.button !== 0) return; var t = e.target; synth = false;      /* a new press: nothing is owed to the one before */
    if (lk && !t.closest('.lk')) { closeLk(); flushExt(); t = SR.elementFromPoint(e.clientX, e.clientY) || t; }
    if (t.closest('.lk')) return;
    if ((E.ui.locOpen || E.ui.noOpen) && !t.closest('.lwrap')) { E.ui.locOpen = E.ui.noOpen = false; $$('.lpop').forEach(function (x) { x.remove(); }); $$('[data-locals],[data-noord]').forEach(function (x) { x.classList.remove('on'); }); }      /* the list closes when he presses anywhere else (taken away by hand: a redraw here would eat his press) */
    if (t.closest('.nin,.hin,.addin')) return;
    if (edit) { edit.end(); t = SR.elementFromPoint(e.clientX, e.clientY) || t;      /* a number he left open is settled first (written if it is a number, said if not); only then does the new gesture start, on what is now under the pointer */
      var ctl = t.closest('button,[data-x],[data-send],[data-unsend],[data-add],[data-slot],[data-ack],[data-notes],.row.free .rf,.row.free .nt'); if (ctl) { synth = true; ctl.click(); return; }
      var sl = t.closest('select'); if (sl) { sl.focus(); try { sl.showPicker(); } catch (x) {} return; } }      /* the calendar he pressed was redrawn too: it is opened for him */      /* the board was redrawn under his finger, so the browser would drop this click: the control he pressed is pressed for him */
    if (kb) { kb = null; render(); t = SR.elementFromPoint(e.clientX, e.clientY) || t; }
    if (t.closest('.nt') || t.closest('.row.free .rf') || t.closest('[data-x]') || t.closest('select') || t.closest('input') || t.closest('button') || t.closest('[data-add]') || t.closest('[data-unsend]') || t.closest('[data-send]')) return;
    var row = t.closest('.row[data-ship]'), oh = t.closest('.oh[data-order]');
    if (row && !row.classList.contains('done') && (row.dataset.frame || !row.classList.contains('over'))) { down = { x: e.clientX, y: e.clientY, key: row.dataset.ship, frame: row.dataset.frame || null, onN: !!row.dataset.frame && !!t.closest('.n'), onH: !!row.dataset.frame && !!t.closest('[data-hour]'), shift: e.shiftKey };      /* the number and the hour of a line are part of the line: pressed and dragged they carry it, pressed and let go they open to be written */ e.preventDefault(); }
    else if (oh && !oh.classList.contains('done')) { down = { x: e.clientX, y: e.clientY, order: oh.dataset.order }; e.preventDefault(); }
    else if (t.closest('.left,.right') && Object.keys(E.ui.sel).length) { E.ui.sel = {}; render(); } });
  /* the elements of what he carries, looked up again after any redraw */
  function srcEls(c) { if (c.order) return $$('#left .oh[data-order="' + c.order + '"]'); if (c.frame) return $$('.frame[data-frame="' + c.frame + '"] .row[data-ship="' + c.key + '"]');
    return c.ids.map(function (id) { return $('#left .row[data-ship="' + id + '"]'); }).filter(Boolean); }
  function relift() { carry.srcs = srcEls(carry); carry.srcs.forEach(function (el) { el.classList.add('lift'); }); }
  function startCarry() { var c = { key: down.key || null, frame: down.frame || null, order: down.order || null, ids: null, tgt: null, n: 0 };
    if (c.order) { var o = order(c.order); if (!o) { down = null; return; } o.ships.forEach(function (s) { c.n += Math.max(0, rest(s.id)); }); }
    else if (c.frame) { var f = frame(c.frame), it = f && item(f, c.key); if (!it) { down = null; return; } c.n = it.n; }
    else { c.ids = E.ui.sel[c.key] || down.shift ? inkIds().filter(function (id) { return E.ui.sel[id] || id === c.key; }) : [c.key]; c.ids.forEach(function (id) { c.n += Math.max(0, rest(id)); }); }      /* a picked line carries all the picked ones. A line that is NOT picked goes alone (a pick he forgot, out of sight, must never ride along); with Shift held it goes together with the picked ones */
    var els = srcEls(c), el = c.ids ? $('#left .row[data-ship="' + c.key + '"]') : els[0]; if (!el) { down = null; return; }
    var fly;
    if (c.ids) { var q = find(c.key); fly = document.createElement('div'); fly.className = 'row'; fly.style.cssText = vars(q.o);      /* a line from the left is drawn as it will stand in a load: mark, name, reference, pallets */
      fly.innerHTML = '<i class="mk"></i><span class="pl"><span class="nm">' + esc(q.s.place) + '</span></span><span class="rf">-' + esc(q.o.ref) + '</span><span class="n"><b>' + rest(c.key) + '</b></span>'; }
    else { fly = el.cloneNode(true); fly.classList.remove('hl', 'in', 'sel', 'cur'); }
    fly.classList.add('fly'); fly.style.width = (c.order ? 200 : 236) + 'px';
    c.more = document.createElement('b'); c.more.className = 'more'; c.said = c.ids && c.ids.length > 1 ? c.ids.length + ' γραμμές · ' + c.n : ''; c.more.textContent = c.said; fly.appendChild(c.more);
    ROOT.appendChild(fly); ROOT.classList.add('carrying'); c.fly = fly; carry = c; relift(); }
  /* how many of what he carries would go in on the head of a load with this much room (the same rule as the drop itself) */
  function fits(room) { if (carry.frame) return Math.max(0, Math.min(carry.n, room)); var o = carry.order && order(carry.order), ids = carry.ids || (o ? o.ships.map(function (s) { return s.id; }) : []), took = 0;
    ids.forEach(function (id) { var r = find(id) ? rest(id) : 0; if (r < 1) return; if (r <= room) { took += r; room -= r; } else if (!took && room >= 1) { took += room; room = 0; } }); return took; }
  function unpreview() { $$('.fitp').forEach(function (x) { x.remove(); }); $$('.tot[data-orig]').forEach(function (x) { x.innerHTML = x.dataset.orig; x.className = x.dataset.was; x.removeAttribute('data-orig'); x.removeAttribute('data-was'); }); }
  function aim(pt) { var over = null;
    $$('.tg').forEach(function (x) { x.classList.remove('tg'); }); $$('[data-fit]').forEach(function (x) { x.removeAttribute('data-fit'); }); insEl.hidden = true; unpreview();
    var el = SR.elementFromPoint(pt.clientX, pt.clientY), tgt = null;
    if (el) { var fr = el.closest('.frame[data-frame]'), slot = el.closest('.frame.new,.rday'), lf = el.closest('.left');
      if (fr) { var fid = fr.dataset.frame, f = frame(fid), rows = $$('.row', fr), at = rows.length, i, rc, head = !!el.closest('.fh,.cap,.plate');
        for (i = 0; i < rows.length; i++) { rc = rows[i].getBoundingClientRect(); if (pt.clientY < rc.top + rc.height / 2) { at = i; break; } }
        if (carry.frame === fid) { i = f ? f.items.indexOf(item(f, carry.key)) : -1; if (!head && rows.length > 1 && at !== i && at !== i + 1) tgt = { frame: fid, at: at }; }      /* inside its own frame: the order of the stops */
        else if (f) { over = fr; tgt = { frame: fid, at: head ? null : at, head: head };
          /* the load shows what its total WILL be, before he lets go: on its body everything he carries goes in (over the truck: amber, with how many too many);
             on its head only what fits. The two places do different things in the same drag, so the difference is on the screen, not only in a manual */
          var room = E.CAP - total(f), part = head && carry.n > room, goes = part ? fits(room) : carry.n, will = total(f) + goes, tt = $('.tot', fr);
          if (part) { fr.dataset.fit = goes > 0 ? 'χωρούν ' + goes : 'γεμάτο'; var hp = document.createElement('b'); hp.className = 'fitp'; hp.textContent = fr.dataset.fit; if (tt) tt.parentNode.insertBefore(hp, tt); }
          if (tt && goes > 0) { tt.dataset.orig = tt.innerHTML; tt.dataset.was = tt.className; tt.className = 'tot pre' + (will > E.CAP ? ' over' : ''); tt.innerHTML = will + (will > E.CAP ? '<small>+' + (will - E.CAP) + '</small>' : ''); } }
        if (tgt) { fr.classList.add('tg'); if (tgt.at != null && rows.length) { rc = (at < rows.length ? rows[at] : rows[rows.length - 1]).getBoundingClientRect(); insEl.hidden = false; insEl.style.width = rc.width + 'px';
            insEl.style.transform = 'translate(' + rc.left + 'px,' + ((at < rows.length ? rc.top : rc.bottom) - 1) + 'px)'; } } }
      else if (slot) { var a = carry.frame && frame(carry.frame);
        if (!(a && a.items.length === 1 && !a.truck && a.day === slot.dataset.day)) { tgt = { day: slot.dataset.day }; slot.classList.add('tg'); } }      /* its own day, and it is alone in its frame: there is nowhere to go */
      else if (lf && carry.frame && carry.key.charAt(0) !== 'x') { tgt = { left: true }; lf.classList.add('tg'); } }
    /* what he carries rides beside and below the pointer; over a load he is aiming at it steps out of that load (under it, or above it near the bottom of the window): never on top of the lines he is about to add to */
    var fx = Math.min(pt.clientX + 14, window.innerWidth - 252), fy = pt.clientY + 16;
    if (over) { var R = over.getBoundingClientRect(), fh = carry.fly.offsetHeight || 30; if (fy < R.bottom + 6 && fy + fh > R.top) { fy = R.bottom + 8; if (fy + fh > window.innerHeight - 44) fy = R.top - fh - 8; } }
    carry.fly.style.transform = 'translate(' + fx + 'px,' + fy + 'px)';
    carry.tgt = tgt; }
  /* near the top or the bottom of the formation the list scrolls by itself while he carries; after any scroll (the wheel too) the place under the pointer is looked up again */
  function autoScroll() { raf = 0; if (!carry || !lastPt) return; var sc = $('#right'), r = sc.getBoundingClientRect(), dy = 0;
    if (lastPt.clientX < r.left) return; if (lastPt.clientY > r.bottom - 40) dy = 9; else if (lastPt.clientY < r.top + 30) dy = -9;
    if (!dy) return; var was = sc.scrollTop; sc.scrollTop = was + dy; if (sc.scrollTop !== was) { aim(lastPt); raf = requestAnimationFrame(autoScroll); } }
  window.addEventListener('pointermove', function (e) { if (down && !carry && (Math.abs(e.clientX - down.x) > 4 || Math.abs(e.clientY - down.y) > 4)) startCarry();
    if (carry) { lastPt = { clientX: e.clientX, clientY: e.clientY }; aim(lastPt); if (!raf) raf = requestAnimationFrame(autoScroll); } });
  $('#right').addEventListener('scroll', function () { if (carry && lastPt) aim(lastPt); });
  function cancelCarry() { ROOT.classList.remove('carrying'); unpreview(); if (carry) { carry.fly.remove(); $$('.lift').forEach(function (x) { x.classList.remove('lift'); }); carry = null; } down = null; lastPt = null; insEl.hidden = true;
    $$('.tg').forEach(function (x) { x.classList.remove('tg'); }); $$('[data-fit]').forEach(function (x) { x.removeAttribute('data-fit'); }); }
  window.addEventListener('pointerup', function (e) {
    if (carry) { var c = carry, t = c.tgt, ok = null; cancelCarry(); flushExt();      /* what came from outside while he carried is on the board first: his drop is judged against the board as it now is */
      if (t) { if (c.order) { var o = order(c.order); if (!t.left) ok = o ? put(o.ships.map(function (s) { return s.id; }), t) : false; }
        else if (c.frame) ok = moveItem(c.frame, c.key, t);
        else if (!t.left) ok = put(c.ids, t);
        if (ok === false && !E.ui.msg) { say('Η κίνηση δεν έγινε: αυτό που κρατούσες άλλαξε στο μεταξύ.'); render(); } }      /* never a drop that does nothing and says nothing */
      flushExt(); return; }
    var d = down; down = null;
    if (d && (d.onN || d.onH)) { var row = $('.frame[data-frame="' + d.frame + '"] .row[data-ship="' + d.key + '"]'); if (row) { if (d.onH) editH(row); else editN(row); } }
    else if (d && d.key && !d.frame) pick([d.key], e.shiftKey);      /* a click on a line that waits picks it (again: lets it go); Shift picks all between */
    else if (d && d.order) { var o2 = order(d.order); if (o2) pick(o2.ships.map(function (s) { return s.id; }).filter(function (id) { return rest(id) > 0; })); }      /* a click on the head of a load picks all of it that waits */
    flushExt(); });
  window.addEventListener('pointercancel', function () { cancelCarry(); flushExt(); });
  window.addEventListener('blur', function () { cancelCarry(); flushExt(); });
  function pick(ids, range) { var ink = inkIds(); ids = ids.filter(function (id) { return ink.indexOf(id) >= 0; }); if (!ids.length) return;
    if (range && E.ui.last && ink.indexOf(E.ui.last) >= 0 && ids.length === 1) { var a = ink.indexOf(E.ui.last), b = ink.indexOf(ids[0]); ink.slice(Math.min(a, b), Math.max(a, b) + 1).forEach(function (id) { E.ui.sel[id] = 1; }); }
    else { var all = ids.every(function (id) { return E.ui.sel[id]; }); ids.forEach(function (id) { if (all) delete E.ui.sel[id]; else E.ui.sel[id] = 1; }); }
    E.ui.last = ids[ids.length - 1]; render(); }

  /* ================= the «—» of a line without an order: tie it to an order that waits, or make it an order ================= */
  var lk = null;
  /* «Νέα παραγγελία…»: the form opens over the sheet; saved, the order is sent to the board and the line tied to it - when he
     closes the form (nothing moves under his hand). Any step that fails leaves the order waiting and the line without one, said */
  var formFor = null;
  const TIE_FAILED = 'Η παραγγελία αποθηκεύτηκε, αλλά η γραμμή έμεινε χωρίς παραγγελία: δέσ’ τη από το «—».';
  function newOrder(fid, key) { var f = frame(fid), it = f && item(f, key); if (!it || !it.free) return; formFor = { fid: fid, key: key }; render();
    function off() { formFor = null; render(); flushExt(); }
    Promise.resolve(adapter().newOrder({ side: SIDE_OF[f.kind], day: f.day, loc: it.loc, pallets: it.n, onClose: off,
      onSaved: function (ids) { tieNew(fid, key, f.kind, it.place, ids); } }))
      .then(function (opened) { if (!opened) off(); })
      .catch(function (err) { console.error('[WN5Loads] order form', err); say('Η φόρμα παραγγελίας δεν άνοιξε. Δοκίμασε ξανά.'); off(); }); }
  async function tieNew(fid, key, kind, place, ids) { var A = adapter(), d = null, sent = [];
    try { for (var i = 0; i < ids.length; i++) { await A.sendOrder(ids[i]); sent.push(ids[i]); } d = await A.load(); }
    catch (err) { console.error('[WN5Loads] new order to the board', err); E.external(function () { E.ui.alerts.push(TIE_FAILED); }); reread(); return; }
    E.sync(d);
    E.external(function () { var pl = String(place).toLowerCase(), hit = null, same = false, ho = null;
      sent.forEach(function (id) { var o = E.S.orders.filter(function (x) { return x.db && x.db.key === kind + ':n' + id; })[0]; if (!o || hit) return;
        var m = o.ships.filter(function (sh) { return sh.place.toLowerCase() === pl; })[0]; hit = m || o.ships[0]; same = !!m; ho = o; });
      if (!hit || !linkFree(fid, key, hit.id)) { E.ui.alerts.push(TIE_FAILED); return; }
      // he changed the place in the form: the line is still tied (it is his order for it), and it is said after the fact, never refused
      if (!same) E.ui.alerts.push('Η γραμμή ' + place + ' δέθηκε με παραγγελία για άλλο σημείο: ' + ((ho.db && ho.db.name) || hit.place) + '.'); }); }
  function closeLk() { if (lk) { lk.el.remove(); lk = null; } }
  function openLk(row) { closeLk(); var fid = row.dataset.frame, key = row.dataset.ship, f = frame(fid), it = f && item(f, key); if (!it || !it.free) return; if (tipEl) tipEl.hidden = true;
    var cs = cands(fid, key).slice(0, 6), el = document.createElement('div'); el.className = 'lk'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Παραγγελία για τη γραμμή ' + it.place);
    // wave 4: with the national order form at hand the new order is made there, with its client and its money; the
    // reference field stays only where there is no form (the prototype, a fixture): two ways to say «new order» would invite mistakes
    var form = !!adapter().newOrder;
    // the day stands on the row, as in «Εκτός πίνακα»: two orders of one place on different days looked the same, and tying the wrong one says nothing
    el.innerHTML = cs.map(function (c) { return '<button class="lkrow" data-tie="' + c.s.id + '" style="' + vars(c.o) + '" title="' + esc('Δέσε με την παραγγελία ' + ((c.o.db && c.o.db.name) || c.o.full)) + '"><em>' + dShort(c.o.day) + '</em><b>-' + esc(c.o.ref) + '</b><span>' + esc(c.s.place) + '</span><i>' + rest(c.s.id) + '</i></button>'; }).join('')
      + (form ? '<button class="lkbtn" data-neworder="1">Νέα παραγγελία…</button>' : '<input class="lkin" placeholder="Αναφορά νέας παραγγελίας" aria-label="Αναφορά νέας παραγγελίας">');
    ROOT.appendChild(el); var r = row.getBoundingClientRect(), w = el.offsetWidth, h = el.offsetHeight;
    el.style.transform = 'translate(' + Math.round(Math.max(8, Math.min(window.innerWidth - w - 8, r.right - w))) + 'px,' + Math.round(r.bottom + 4 + h > window.innerHeight - 8 ? r.top - h - 4 : r.bottom + 4) + 'px)';
    lk = { fid: fid, key: key, el: el }; var inp = $('.lkin', el), first = $('.lkrow', el) || $('.lkbtn', el); if (first) first.focus(); else if (inp) inp.focus();
    // ↑ ↓ walk the orders and the button; Enter is the button's own
    el.addEventListener('keydown', function (e) { if (e.target === inp) return; e.stopPropagation(); if (e.key === 'Escape') { e.preventDefault(); closeLk(); flushExt(); return; }
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return; e.preventDefault(); var bs = $$('button', el), i = bs.indexOf(SR.activeElement); i = (i + (e.key === 'ArrowDown' ? 1 : -1) + bs.length) % bs.length; bs[i].focus(); });
    el.addEventListener('click', function (e) { if (e.target.closest('[data-neworder]') && lk) { var n = lk; closeLk(); newOrder(n.fid, n.key); return; }
      var b = e.target.closest('[data-tie]'); if (!b || !lk) return; var a = lk; closeLk(); if (!linkFree(a.fid, a.key, b.dataset.tie)) render(); flushExt(); });
    if (!inp) return;
    inp.addEventListener('keydown', function (e) { e.stopPropagation(); if (e.key === 'Escape') { e.preventDefault(); closeLk(); flushExt(); return; } if (e.key !== 'Enter' || !lk) return; e.preventDefault(); if (!inp.value.trim()) return;
      var a = lk, res = orderFromFree(a.fid, a.key, inp.value); if (res === false) { inp.classList.add('bad'); inp.select(); if (E.ui.msg) render(); return; } closeLk(); flushExt(); });      /* a reference that cannot be: the field stays open, marked, and the board says why when there is a why */
    inp.addEventListener('input', function () { inp.classList.remove('bad'); }); }

  /* ================= typing: a number of a line, or a line with no order behind it ================= */
  var edit = null;      /* a number or a line being typed: nothing from outside, and no failure, ever writes it for him */
  function whole(v) { v = String(v).trim(); return /^\d{1,2}$/.test(v) ? +v : NaN; }      /* whole pallets only: «2,5» or «1e1» is not turned into something else, it is refused */
  function editN(row, text, caret) { var sp = $('.n', row), fid = row.dataset.frame, k = row.dataset.ship, f = frame(fid), it = f && item(f, k); if (!sp || !it) return;
    var inp = document.createElement('input'); inp.className = 'nin'; inp.inputMode = 'numeric'; inp.value = text == null ? it.n : text; inp.setAttribute('aria-label', 'Παλέτες σε αυτό το φορτίο'); sp.replaceWith(inp); inp.focus(); if (text == null) inp.select(); else { var cc = caret == null ? inp.value.length : caret; inp.setSelectionRange(cc, cc); } var done = false;
    function end(ok, key) { if (done) return; var v = whole(inp.value), same = String(inp.value).trim() === String(it.n);
      if (ok && key && !(v >= 1)) { inp.classList.add('bad'); inp.select(); return; }       /* something that cannot be: the number stays open, in red */
      done = true; edit = null; flushExt();
      if (ok && !(v >= 1) && !same) { say('Ο αριθμός δεν μπήκε: θέλει ακέραιες παλέτες, από 1 ως 99.', true); render(); }      /* he clicked away from something that is not a number: it is not written, and that is said */
      else if (!(ok && v >= 1 && setQty(fid, k, v))) render();
      flushExt(); }
    edit = { cancel: function () { done = true; }, end: function () { end(true); }, snap: function () { return { t: 'n', f: fid, k: k, v: inp.value, c: inp.selectionStart }; } };
    inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); end(true, true); } else if (e.key === 'Escape') { e.preventDefault(); end(false); } e.stopPropagation(); });
    inp.addEventListener('input', function () { inp.classList.remove('bad'); });
    inp.addEventListener('blur', function () { end(true); }); }
  /* the hour of a stop, typed where it shows. What the board offers from memory is in the field, selected: Enter takes it; leaving the field writes only what he typed himself */
  function editH(row, text, caret) { var sp = $('.hr', row), fid = row.dataset.frame, k = row.dataset.ship, f = frame(fid), it = f && item(f, k); if (!sp || !it) return;
    var inp = document.createElement('input'), typed = text != null, done = false; inp.className = 'hin'; inp.placeholder = 'ώρα'; inp.setAttribute('aria-label', 'Ώρα, προαιρετική'); inp.value = text == null ? (it.h || hint(f, it)) : text; sp.remove(); $('.nm', row).after(inp); inp.focus();      /* the field stands with the name, like the hour it becomes */
    if (text == null) inp.select(); else { var cc = caret == null ? inp.value.length : caret; inp.setSelectionRange(cc, cc); }
    function end(ok, key) { if (done) return; var h = hourOf(inp.value);
      if (ok && key && h === null) { inp.classList.add('bad'); inp.select(); return; }      /* something that is not an hour: the field stays open, marked */
      done = true; edit = null; flushExt();
      if (ok && h === null && typed) { say('Η ώρα δεν μπήκε: γράψε την όπως 8, 8:30 ή 8-10.', true); render(); }
      else if (!(ok && h !== null && (key || typed) && setHour(fid, k, inp.value))) render();
      flushExt(); }
    edit = { cancel: function () { done = true; }, end: function () { end(true); }, snap: function () { return { t: 'h', f: fid, k: k, v: inp.value, c: inp.selectionStart }; } };
    inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); end(true, true); } else if (e.key === 'Escape') { e.preventDefault(); end(false); } e.stopPropagation(); });
    inp.addEventListener('input', function () { typed = true; inp.classList.remove('bad'); });
    inp.addEventListener('blur', function () { end(true); }); }
  /* a line with no load behind it, typed where it goes: a location and a number, as he writes them in his sheet */
  function addLine(el, pl0, n0, on, caret) { var fid = el.dataset.add || '', day = fid ? '' : el.dataset.slot, box = document.createElement('div'); box.className = 'addin';
    // 126: the places of the catalogue are offered while he types (one list per sheet, in its own shadow tree)
    var A = adapter(), names = A.places ? A.places() : [];
    if (names.length && !$('#lbplaces')) { var dl = document.createElement('datalist'); dl.id = 'lbplaces'; var once = new Set(); dl.innerHTML = names.filter(function (x) { if (once.has(x.label)) return false; once.add(x.label); return true; }).map(function (x) { return '<option value="' + esc(x.label) + '">'; }).join('');      /* a name twice in the catalogue is offered once: two equal choices tell him nothing */ ROOT.appendChild(dl); }
    box.innerHTML = '<input placeholder="Τοποθεσία" aria-label="Τοποθεσία"' + (names.length ? ' list="lbplaces"' : '') + '><input inputmode="numeric" placeholder="παλ." aria-label="Παλέτες">';
    if (fid) el.replaceWith(box); else { var host = document.createElement('div'); host.className = 'frame typing'; host.appendChild(box);      /* a load opened by typing: the «+» of a day becomes the place where its first line is written */
      if (el.classList.contains('frame')) el.replaceWith(host); else { el.closest('.rday').after(host); el.style.visibility = 'hidden'; } }
    var a = box.firstChild, b = box.lastChild, done = false; a.value = pl0 || ''; b.value = n0 || ''; var fx = on === 'b' ? b : a, fc = caret == null ? fx.value.length : caret; fx.focus(); fx.setSelectionRange(fc, fc);
    function end(ok, key) { if (done) return; var pl = a.value.trim(), n = whole(b.value);
      if (ok && key && !(pl && n >= 1)) { var w = pl ? b : a; w.classList.add('bad'); w.focus(); return; }
      // the place is one of the catalogue (126: the base makes the point there). Without a catalogue (a fixture board) the line
      // is kept as typed; the base would refuse it, and the write says so
      var P = ok && pl && n >= 1 && A.place ? A.place(pl) : null;
      // a place that is not in the catalogue: on Enter the line stays open and red with what he typed. Left (a press elsewhere,
      // focus gone) it is dropped and the strip names the place: kept open it would hold the board busy and the press he made
      // elsewhere would open a second line beside it (code review 6/12)
      if (P && P.why) { a.classList.add('bad'); a.setAttribute('aria-invalid', 'true'); say(P.why); renderMsg(); if (key) { a.focus(); a.select(); return; } }
      done = true; edit = null; flushExt();
      if (P && P.why) { render(); flushExt(); return; }
      if (ok && pl && n >= 1) { if (!(fid ? addFree(fid, P ? P.name : pl, n, P ? P.loc : undefined) : addFreeDay(day, P ? P.name : pl, n, P ? P.loc : undefined))) render(); }
      else { if (ok && (pl || b.value)) say('Η γραμμή δεν μπήκε: θέλει τοποθεσία και ακέραιες παλέτες, από 1 ως 99.', true); render(); }
      flushExt(); }
    edit = { cancel: function () { done = true; }, end: function () { end(true); }, snap: function () { var fo = SR.activeElement === b ? b : a; return { t: 'a', f: fid, d: day, a: a.value, b: b.value, on: fo === b ? 'b' : 'a', c: fo.selectionStart }; } };
    box.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); if (e.target === a && !b.value) b.focus(); else end(true, true); } else if (e.key === 'Escape') { e.preventDefault(); end(false); } e.stopPropagation(); });
    box.addEventListener('input', function (e) { e.target.classList.remove('bad'); e.target.removeAttribute('aria-invalid'); });
    box.addEventListener('focusout', function (e) { if (!box.contains(e.relatedTarget)) end(true); }); }

  /* ================= clicks, keys ================= */
  SR.addEventListener('click', function (e) { var t = e.target; if (e.isTrusted && synth) { synth = false; return; }      /* the browser's own click of that same press, if it comes: already done above */
    var kd = t.closest('[data-kind]'); if (kd) { E.S.kind = kd.dataset.kind; E.ui.cur = null; kb = null; render(); return; }
    if (t.closest('[data-undo]')) { undo(); return; }
    if (t.closest('[data-redo]')) { redo(); return; }
    if (t.closest('[data-close]')) { close(); return; }
    if (t.closest('[data-allalerts]')) { E.ui.allAlerts = true; render(); return; }
    var mx = t.closest('[data-msgx]'); if (mx) { if (mx.dataset.msgx === 'i') E.ui.msg = ''; else E.ui.alerts.splice(+mx.dataset.msgx, 1); render(); return; }
    if (t.closest('[data-unsel]')) { E.ui.sel = {}; kb = null; render(); return; }
    var ad = t.closest('[data-add]'); if (ad) { addLine(ad); return; }
    var ns = t.closest('[data-slot]'); if (ns && !t.closest('.typing')) { addLine(ns); return; }      /* a load can start from a place and a number, with no order behind it yet */
    var fl = t.closest('.row.free'); if (fl && (t.closest('.nt') || t.closest('.rf'))) { openLk(fl); return; }
    if (t.closest('[data-out]')) { E.ui.outOpen = !E.ui.outOpen; render(); return; }
    var sd = t.closest('[data-send]'); if (sd) { send(sd.dataset.send); return; }
    var us = t.closest('[data-unsend]'); if (us) { unsend(us.dataset.unsend); return; }
    var nr = t.closest('[data-notes]'); if (nr) { var qn = find(nr.dataset.notes); if (qn) { E.ui.ack[qn.s.id] = qn.s.n; readNotes(E.notesOf(qn.s).map(function (n) { return n.id; })); } return; }
    var lr = t.closest('[data-leftread]'); if (lr) { readNotes([+lr.dataset.leftread]); return; }
    var ak = t.closest('[data-ack]'); if (ak) { var qa = find(ak.dataset.ack); if (qa) { E.ui.ack[qa.s.id] = qa.s.n; render(); } return; }
    if (t.closest('[data-past]')) { E.ui.past = !E.ui.past; E.ui.kept = {}; E.ui.stk = {}; render(); return; }      /* closing the door = he is done correcting: everything that was carried out is away again */
    if (t.closest('[data-locals]')) { E.ui.locOpen = !E.ui.locOpen; E.ui.noOpen = false; render(); return; }
    if (t.closest('[data-noord]')) { E.ui.noOpen = !E.ui.noOpen; E.ui.locOpen = false; render(); return; }
    var gt = t.closest('[data-goto]'); if (gt) { var gf = frame(gt.dataset.goto); E.ui.locOpen = E.ui.noOpen = false; if (gf) { E.S.kind = gf.kind; if (!showF(gf)) { E.ui.past = true; E.ui.kept = {}; E.ui.stk = {}; }      /* a load that has left is shown by opening «Περασμένα» */
        render(); var ge = $('.frame[data-frame="' + gf.id + '"]'); if (ge) { if (ge.scrollIntoView) ge.scrollIntoView({ block: 'center' }); ge.classList.add('flash'); } } else render(); return; }
    var lc = t.closest('[data-local]'); if (lc) { var lf = frame(lc.dataset.local); lc.blur(); if (lf) setLocal(lf.id, !lf.local); return; }
    var cp = t.closest('[data-copy]'); if (cp) { var txt = sheet(cp.dataset.copy); cp.blur(); cp.classList.add('ok'); setTimeout(function () { cp.classList.remove('ok'); }, 1100);
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt).catch(function () {}); return; }
    var x = t.closest('[data-x]'); if (x) { var row = x.closest('.row'); if (row.dataset.frame) moveItem(row.dataset.frame, row.dataset.ship, { left: true, del: true }); else if (x.dataset.un) unstrike(row.dataset.ship); else strike(row.dataset.ship); return; }
    });
  SR.addEventListener('change', function (e) { var d = e.target.closest('[data-date]'); if (d) setDay(d.dataset.date, d.value); });
  /* the keyboard, for the one who does this all day: ↑ ↓ walk the lines that wait, Space picks, Enter lifts what is picked (or the line he is on),
     ← → walk the loads and the places for a new one, Enter puts it there. Nothing moves or fades in after a key: it is simply there */
  function kbTargets() { return $$('#right .frame[data-frame], #right [data-slot]'); }
  function markKb() { var ts = kbTargets(); if (!ts.length) { kb = null; return; } kb.ti = (kb.ti % ts.length + ts.length) % ts.length; var el = ts[kb.ti], box = el.closest('.rday') || el; box.classList.add('tg'); if (el.scrollIntoView) el.scrollIntoView({ block: 'nearest' }); }
  function onKey(e, tg) {
    if (e.key === 'Escape') { if (carry || down) { cancelCarry(); e.preventDefault(); flushExt(); } else if (lk) { closeLk(); flushExt(); } else if (E.ui.locOpen || E.ui.noOpen) { E.ui.locOpen = E.ui.noOpen = false; render(); } else if (kb) { kb = null; render(); flushExt(); } else if (Object.keys(E.ui.sel).length || E.ui.cur) { E.ui.sel = {}; E.ui.cur = null; render(); } return; }
    if (!E.S.open || lk) return;      /* while the small list of a line is open the keys belong to it */
    if ((e.ctrlKey || e.metaKey) && (e.code === 'KeyY' || e.code === 'KeyZ')) { e.preventDefault(); if (carry || down) return;      /* nothing steps back or forward while something is in his hand: the board must not change (or change tab) under a drop */
      kb = null; if (e.code === 'KeyY' || e.shiftKey) redo(); else undo(); return; }
    if (carry || down || e.ctrlKey || e.metaKey || e.altKey || (tg.closest && tg.closest('input,select'))) return;
    var k = e.key, ink = inkIds(), i; if ((k === 'Enter' || k === ' ') && tg.closest && tg.closest('button')) return;      /* a button that has the focus keeps its own Enter and Space; the arrows are always his */
    if (kb) { if (k === 'ArrowRight' || k === 'ArrowDown') kb.ti++; else if (k === 'ArrowLeft' || k === 'ArrowUp') kb.ti--;
      else if (k === 'Enter') { var el = kbTargets()[kb.ti], ids = kb.ids, at = ink.indexOf(ids[0]), tg = el ? (el.dataset.frame ? { frame: el.dataset.frame } : { day: el.dataset.slot }) : null; kb = null; flushExt(); E.V.quiet = true; if (tg) put(ids, tg);
        ink = inkIds(); E.ui.cur = ink[Math.min(at, ink.length - 1)] || null; E.V.quiet = true; render(); flushExt(); e.preventDefault(); return; }
      else return;
      e.preventDefault(); E.V.quiet = true; render(); return; }
    if (k === 'ArrowDown' || k === 'ArrowUp') { if (!ink.length) return; i = ink.indexOf(E.ui.cur); i = i < 0 ? (k === 'ArrowDown' ? 0 : ink.length - 1) : Math.max(0, Math.min(ink.length - 1, i + (k === 'ArrowDown' ? 1 : -1)));
      E.ui.cur = ink[i]; e.preventDefault(); E.V.quiet = true; render(); var r = $('#left .row.cur'); if (r && r.scrollIntoView) r.scrollIntoView({ block: 'nearest' }); return; }
    if (k === ' ' && E.ui.cur) { e.preventDefault(); E.V.quiet = true; pick([E.ui.cur]); return; }
    if (k === 'Enter' && (E.ui.cur || selIds().length)) { var ids2 = E.ui.cur ? (E.ui.sel[E.ui.cur] || e.shiftKey ? inkIds().filter(function (id) { return E.ui.sel[id] || id === E.ui.cur; }) : [E.ui.cur]) : selIds(); var ts = kbTargets(), d0 = find(ids2[0]).o.day, ti = 0;
      ts.forEach(function (el, j) { if (el.dataset.slot === d0) ti = j; }); if (!ts.length) return; kb = { ids: ids2, ti: ti }; e.preventDefault(); E.V.quiet = true; render(); }  }

  /* the «!»: its message comes when the pointer is on it, at once, and goes when it leaves */
  var tipEl = document.createElement('div'); tipEl.className = 'tip'; tipEl.hidden = true; tipEl.setAttribute('role', 'tooltip'); ROOT.appendChild(tipEl);
  function tip(el) { if (!el || carry) { tipEl.hidden = true; return; } tipEl.textContent = el.dataset.tip; tipEl.hidden = false; var r = el.getBoundingClientRect(), w = tipEl.offsetWidth, h = tipEl.offsetHeight;
    tipEl.style.transform = 'translate(' + Math.max(8, Math.min(window.innerWidth - w - 8, r.left + r.width / 2 - w / 2)) + 'px,' + (r.top - h - 6 < 8 ? r.bottom + 6 : r.top - h - 6) + 'px)'; }
  SR.addEventListener('mouseover', function (e) { tip(e.target.closest && e.target.closest('[data-tip]')); });
  /* pointing at a line shows where the same shipment is on the other side */
  SR.addEventListener('mouseover', function (e) { var r = e.target.closest && e.target.closest('.row[data-ship]'); $$('.row.hl').forEach(function (x) { x.classList.remove('hl'); });
    if (r && !carry) $$('.row[data-ship="' + r.dataset.ship + '"]').forEach(function (x) { if (x !== r) x.classList.add('hl'); }); });

  function onKeyIn(e) { if (!E.S.open) return; onKey(e, e.composedPath()[0] || e.target); e.stopPropagation(); }
  // keys that start outside the sheet (nothing focused in it) are its own while it is open: the Weekly underneath must not move
  function onKeyOut(e) { if (!E.S.open || formFor || e.composedPath().indexOf(host) >= 0) return;      /* the order form over the sheet has its own keys */ onKey(e, e.target); e.stopImmediatePropagation(); }
  host.addEventListener('keydown', onKeyIn);
  window.addEventListener('keydown', onKeyOut, true);
  // closing from outside (the Weekly) never writes what he was still typing: it is dropped, as Esc drops it
  /* «Το είδα» on a notice (125): it leaves the board at once and is marked in the base, one POST per notice (as the Weekly's «Σημείωσα»). One that
     is not marked comes back, and the board says why (principle 1) */
  function readNotes(ids) { ids = ids.filter(function (id) { return id != null && !isNaN(id); }); if (!ids.length) { render(); return; }
    E.markRead(ids); render();
    (async function () { for (var i = 0; i < ids.length; i++) {
      try { await planFetch('POST', '/plan/notices/' + Number(ids[i]) + '/read', { body: {} }); }
      catch (err) { var back = ids.slice(i); E.unread(back); E.external(function () { E.ui.alerts.push('Η ειδοποίηση δεν σημειώθηκε ως διαβασμένη' + (err && err.message ? ': ' + err.message : '.') + ' Ξαναφαίνεται.'); });
        reread(); return; } } })(); }
  function close() { cancelCarry(); closeLk(); if (cf) cf.end(null); if (edit) { edit.cancel(); edit = null; } kb = null; E.S.open = false; render(); }
  /* owner 8/12 («να μπουν στον πίνακα κατευθείαν»): an order sent from the Weekly's row is shown at once, on its side's tab, its
     first point that still waits marked and in view. false = the board has no such order (said by the caller, never silent) */
  function show(ref) { var hit = E.S.orders.filter(function (x) { return x.db && !x.del && x.sent && (ref.order_id != null ? x.db.order_id === ref.order_id : x.db.nat_order_id === ref.nat_order_id); });
    var o = hit.filter(function (x) { return x.ships.some(function (s) { return rest(s.id) > 0; }); })[0] || hit[0]; if (!o) return false;
    var s = o.ships.filter(function (x) { return rest(x.id) > 0; })[0]; E.S.kind = o.kind; E.ui.cur = s ? s.id : null; render();
    var el = $('#left .row.cur') || $('#left [data-order="' + o.id + '"]'); if (el && el.scrollIntoView) el.scrollIntoView({ block: 'center' }); return true; }
  return { E: E, render: render, close: close, show: show, busy: busy, ask: ask };
}

// opts.focus = {order_id} | {nat_order_id}: the order just sent from the Weekly (WN5Act toBoard), shown when the board opens
const NOT_SHOWN = 'Η παραγγελία στάλθηκε στον πίνακα αλλά δεν φαίνεται στη λίστα του. Πες το στον Δημήτρη.';
async function open(opts) {
  if (!on()) return false;
  const focus = opts && opts.focus;
  try {
    if (!document.querySelector('link[data-wn5-loads-font]')) { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = FONT; l.setAttribute('data-wn5-loads-font', '1'); document.head.appendChild(l); }
    if (!ctl) ctl = mount();
    const E = ctl.E;
    let data = null, why = '';
    // 126: the places of the catalogue for a line typed without an order (one read per session, PlanIds)
    if (typeof PlanIds !== 'undefined') { try { await PlanIds.load(); } catch (err) { console.error('[WN5Loads] places', err); } }
    // a day not set is a setting, said on the sheet; any other failure is also a fault, logged
    try { data = await adapter().load(); } catch (err) { if (!(err && err.lbSay)) console.error('[WN5Loads] load', err); why = (err && err.lbSay) || LOAD_FAILED; }
    gen++; reading = false; again = false; stale = false; otherSaid = false;
    E.load(data || { kind: 'A', today: todayIso(), orders: [] });
    if (why) E.say(why);
    E.S.open = true; ctl.render();
    if (data && focus && !ctl.show(focus)) { E.say(NOT_SHOWN); ctl.render(); }
    if (data) { otherSay(data); startPoll(); }
  } catch (err) {
    // the door is an inline onclick: a throw here would be an unhandled rejection, seen by nobody (principle 1)
    console.error('[WN5Loads] open', err);
    if (typeof toast === 'function') toast('Τα φορτία δεν άνοιξαν. Δοκίμασε ξανά σε λίγο.', 'error');
    return false;
  }
  return true;
}
function close() { stopPoll(); if (ctl) ctl.close(); }
// the door on the Weekly: at the right end of the ΕΠΟΜΕΝΑ band (owner 8/12), only while the flag is open
function doorHTML() {
  return '<span class="wn5-loads-door"><button type="button" class="btn-scan" onclick="WN5Loads.open()" title="Φορτία χωρίς φορτηγό, ανά ημέρα">Φορτία</button></span>';
}

const api = { on: on, open: open, close: close, doorHTML: doorHTML, get board() { return ctl ? ctl.E : null; } };
if (typeof window !== 'undefined') window.WN5Loads = api;
})();
