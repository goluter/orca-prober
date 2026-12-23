export const CSS = `
*{box-sizing:border-box}
body{margin:0;background:var(--orca-background);color:var(--orca-foreground);font:13px/1.55 var(--orca-font-sans,system-ui);--add:#16a34a22;--del:#dc262622;--mark:#f59e0b2e;--amber:#b45309;--red:#b91c1c;--green:#15803d}
.dark body{--amber:#fbbf24;--red:#f87171;--green:#4ade80}
#app{display:grid;grid-template-rows:auto auto 1fr;height:100vh}
header{display:flex;align-items:center;gap:10px;padding:10px 20px;flex-wrap:wrap}
h1{font-size:16px;margin:0}h2{font-size:17px;margin:0 0 4px}h3{font-size:13px;margin:24px 0 4px}
.grow{flex:1}.muted{color:var(--orca-muted-foreground)}.mono{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px}
.pill{padding:1px 8px;border-radius:99px;font-size:12px;font-weight:600;border:1px solid currentColor;white-space:nowrap}
.amber{color:var(--amber)}.red{color:var(--red)}.green{color:var(--green)}
button{font:inherit;cursor:pointer;border-radius:6px;border:1px solid var(--orca-border);background:transparent;color:inherit;padding:5px 12px;min-height:30px}
button.main{background:var(--orca-primary);color:var(--orca-primary-foreground,#fff);border-color:var(--orca-primary);font-weight:600}
button.text{border:0;padding:2px 6px;min-height:24px;font-weight:600;text-decoration:underline;text-underline-offset:3px}
button:disabled{opacity:.5;cursor:default}
:focus-visible{outline:2px solid var(--orca-ring,var(--orca-primary));outline-offset:1px}
nav[role=tablist]{display:flex;gap:4px;padding:0 16px;border-bottom:1px solid var(--orca-border)}
nav[role=tablist] button{border:0;border-radius:0;border-bottom:2px solid transparent;padding:6px 8px}
nav[role=tablist] button[aria-selected=true]{border-color:var(--orca-primary);font-weight:600}
main{display:grid;grid-template-columns:240px 1fr;min-height:0}
aside{overflow:auto;border-right:1px solid var(--orca-border);padding:10px}
aside p{margin:10px 8px 2px;font-size:12px}
aside button{display:flex;justify-content:space-between;gap:8px;width:100%;border:0;text-align:left;padding:4px 8px}
aside button span:first-child{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
aside button span:last-child{font-size:12px;flex:none}
aside button[aria-current=true]{background:var(--orca-muted);font-weight:600}
section{overflow:auto;min-width:0}
.path{position:sticky;top:0;z-index:1;background:var(--orca-background);border-bottom:1px solid var(--orca-border);padding:8px 16px;font-weight:600}
.line{display:grid;grid-template-columns:44px 44px 16px 1fr;font:12px/20px ui-monospace,SFMono-Regular,Menlo,monospace}
.line>*{padding:0 6px;white-space:pre-wrap;overflow-wrap:anywhere}
.num{border:0;border-radius:0;min-height:20px;padding:0 6px;text-align:right;color:var(--orca-muted-foreground);font:inherit}
button.num:hover{color:var(--orca-foreground);text-decoration:underline}
.add{background:var(--add)}.del{background:var(--del)}.mark{background:var(--mark)}
.gap{border-top:1px dashed var(--orca-border);margin:10px 0}
.card{margin:6px 16px 8px 104px;padding:10px 14px;border:1px solid var(--orca-border);border-radius:8px;background:var(--orca-card,transparent)}
.card.note{border-left:3px solid var(--orca-primary)}.card.miss{border-left:3px solid var(--red)}.card.draft{border-style:dashed}.card.at{border-left:3px solid var(--amber);padding:5px 12px}
.card p{margin:2px 0;white-space:pre-wrap;overflow-wrap:anywhere}
.row{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
label{display:block;font-weight:600;margin:8px 0 3px}
textarea{width:100%;font:inherit;color:inherit;background:var(--orca-background);border:1px solid var(--orca-muted-foreground);border-radius:6px;padding:7px 9px;resize:vertical}
.bar{padding:8px 20px;border-bottom:1px solid var(--orca-border)}
.parts{padding:20px 28px;max-width:820px}
.point{display:flex;gap:12px;padding:10px 0;border-bottom:1px solid var(--orca-border)}
.point input{width:20px;height:20px;flex:none}.point p{margin:2px 0;white-space:pre-wrap}
.empty{padding:60px 20px;text-align:center}
@media(max-width:640px){main{grid-template-columns:1fr;grid-template-rows:auto 1fr}aside{max-height:30vh;border-right:0;border-bottom:1px solid var(--orca-border)}.card{margin-left:16px}}
`
