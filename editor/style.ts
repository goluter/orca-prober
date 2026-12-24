export const CSS = `
*{box-sizing:border-box}
body{margin:0;background:var(--orca-background);color:var(--orca-foreground);font:13px/1.55 var(--orca-font-sans,system-ui);--add:#16a34a22;--del:#dc262622;--mark:#f59e0b2e;--amber:#b45309;--red:#b91c1c;--green:#15803d;--fix:#6d4bc3;--sel:#7c5cd62e}
.dark body{--amber:#fbbf24;--red:#f87171;--green:#4ade80;--fix:#b39df3}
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
main{display:grid;grid-template-columns:var(--side,320px) 6px minmax(0,1fr);min-height:0}
aside{overflow:auto;padding:10px}
aside+section{grid-column:2/-1;border-left:1px solid var(--orca-border)}
.grip{cursor:col-resize;border-left:1px solid var(--orca-border);touch-action:none}.grip:hover,.grip:focus-visible{background:var(--orca-primary);outline:0}
aside p{margin:10px 8px 2px;font-size:12px}
aside button:not(.text){display:flex;justify-content:space-between;gap:8px;width:100%;border:0;text-align:left;padding:4px 8px}
aside button>span:last-child{font-size:12px;flex:none}
aside>button[aria-current=true],.file.here{background:var(--orca-muted);font-weight:600}
aside .head{padding:0 8px}aside progress{display:block;width:calc(100% - 16px);height:4px;margin:6px 8px;accent-color:var(--orca-primary)}
.narrow{display:none}
.file{display:flex;align-items:flex-start;border-radius:6px}.file button{min-width:0;padding-left:0}
.name{min-width:0;display:grid;overflow-wrap:anywhere;line-height:1.4}.name .muted{font-size:12px;font-weight:400}
.file.done .name{color:var(--orca-muted-foreground)}
.seen{display:flex;align-items:center;gap:6px;margin:0;cursor:pointer;flex:none}.file .seen{width:30px;height:28px;justify-content:center}
.seen input{width:16px;height:16px;margin:0;accent-color:var(--orca-primary);cursor:pointer}
.fixed{color:var(--fix)}.card.fix{border-left:3px solid var(--fix)}.answer{border-top:1px solid var(--orca-border);padding-top:6px;margin-top:6px!important}
.fixbar{box-shadow:inset 3px 0 var(--fix)}
.clip{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
.split{display:inline-flex;gap:1px}.split button{display:flex;gap:4px}.split .clip{max-width:190px}.split button:first-child{border-radius:6px 0 0 6px}.split button:last-child{border-radius:0 6px 6px 0;padding:5px 9px}
button.on{border-color:var(--fix);color:var(--fix);font-weight:600}
.send{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:20px}fieldset{border:0;margin:0;padding:0;min-width:0}legend{font-weight:600;padding:0;margin-bottom:4px}
.pick{display:flex;flex-wrap:wrap;align-items:center;gap:8px;font-weight:400;margin:0;padding:3px 0;cursor:pointer}.pick input{margin:0;accent-color:var(--orca-primary)}
section{overflow:auto;min-width:0}
.path{position:sticky;top:0;z-index:1;background:var(--orca-background);border-bottom:1px solid var(--orca-border);padding:8px 16px;font-weight:600}
.line{display:grid;grid-template-columns:44px 44px 16px 1fr;font:12px/20px ui-monospace,SFMono-Regular,Menlo,monospace}
.line.sel{background:var(--sel)}
.line>*{padding:0 6px;white-space:pre-wrap;overflow-wrap:anywhere}
.num{border:0;border-radius:0;min-height:20px;padding:0 6px;text-align:right;color:var(--orca-muted-foreground);font:inherit}
button.num{user-select:none;touch-action:none}button.num:hover{color:var(--orca-primary-foreground,#fff);background:var(--orca-primary)}
.add{background:var(--add)}.del{background:var(--del)}.mark{background:var(--mark)}
.gap{border-top:1px dashed var(--orca-border);margin:10px 0}
.card{margin:6px 16px 8px 104px;padding:10px 14px;border:1px solid var(--orca-border);border-radius:8px;background:var(--orca-card,transparent)}
.card.note{border-left:3px solid var(--orca-primary)}.card.miss{border-left:3px solid var(--red)}.card.draft{border-style:dashed}.card.at{border-left:3px solid var(--amber);padding:5px 12px}
.under{margin:0 16px 10px 100px}
.card p{margin:2px 0;white-space:pre-wrap;overflow-wrap:anywhere}
.row{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
label{display:block;font-weight:600;margin:8px 0 3px}
textarea{width:100%;font:inherit;color:inherit;background:var(--orca-background);border:1px solid var(--orca-muted-foreground);border-radius:6px;padding:7px 9px;resize:vertical}
.bar{padding:8px 20px;border-bottom:1px solid var(--orca-border)}
.parts{padding:20px 28px;max-width:820px}
.point{display:flex;gap:12px;padding:10px 0;border-bottom:1px solid var(--orca-border)}
.point input{width:20px;height:20px;flex:none}.point p{margin:2px 0;white-space:pre-wrap}
.empty{padding:60px 20px;text-align:center}
input[type=text]{width:100%;height:32px;font:inherit;color:inherit;background:var(--orca-background);border:1px solid var(--orca-muted-foreground);border-radius:6px;padding:0 9px}
input[type=text].short{width:150px}input[type=text].tiny{width:76px}
a{color:var(--orca-primary);font-weight:600;overflow-wrap:anywhere}.live{color:var(--orca-primary)}
.full{grid-column:1/-1}.end{justify-content:flex-end;margin-top:10px}.top{align-items:flex-start!important}.top>.text{margin-left:auto}
.about{display:grid;grid-template-columns:minmax(0,1fr) 320px;gap:48px;padding:8px 20px 24px;max-width:1200px}
.box{padding:12px 0 14px;border-top:1px solid var(--orca-border)}.box.first,.about>div:last-child>.box{border-top:0}.box h3{margin:0;font-size:14px}.box p{margin:3px 0}.lead{white-space:pre-wrap;max-width:680px;font-size:14px}
.two{display:grid;grid-template-columns:1fr 1fr;gap:28px}.two ul{margin:4px 0;padding-left:18px}
.item{display:flex;align-items:flex-start;gap:8px;padding:7px 0}.item p{margin:0;white-space:pre-wrap;overflow-wrap:anywhere}.item>.grow{min-width:0}.tools{flex:none;opacity:.75}.item:hover .tools,.tools:focus-within{opacity:1}
.form{padding:4px 0 10px}.start{max-width:520px;margin:9vh auto 0;padding:0 20px}
.metrics{padding:16px 20px;display:grid;gap:14px}.metrics:empty{display:none}.list{border:1px solid var(--orca-border);border-radius:10px;overflow:hidden}.list .item{padding:8px 16px;border-top:1px solid var(--orca-border)}
.mrow{display:grid;grid-template-columns:minmax(0,1fr) 120px 120px 120px 230px;gap:14px;align-items:center;width:100%;padding:9px 16px;text-align:left;font-variant-numeric:tabular-nums}
button.mrow{border:0;border-radius:0}.cap{font-size:12px;color:var(--orca-muted-foreground)}.metricrow{border-top:1px solid var(--orca-border)}.metricrow.open>button.mrow{background:var(--orca-muted)}
.sub{padding:5px 16px 7px 32px}.v{text-align:right}.v i{display:none;font-style:normal}.strong{font-weight:700}.tell.wide{grid-column:5}.n{overflow-wrap:anywhere}
.say::before{content:'';display:inline-block;width:8px;height:8px;border-radius:50%;background:currentColor;margin-right:7px}
.why{padding:8px 16px;border-top:1px solid var(--orca-border)}.detail{padding:12px 16px 14px;border-top:1px solid var(--orca-border);display:grid;gap:10px}.detail p{margin:0;white-space:pre-wrap}.detail>*{min-width:0}
.chart{display:flex;flex-wrap:wrap;gap:24px;align-items:flex-start}.chart>svg{max-width:100%}.chart>.scroll{flex:1 1 380px;min-width:0}
svg text{font-size:12px;fill:var(--orca-muted-foreground)}svg text.num{fill:currentColor;font-weight:600}svg polyline{fill:none;stroke:var(--orca-primary);stroke-width:2}svg circle{fill:var(--orca-primary)}svg .aim{stroke:var(--orca-muted-foreground);stroke-dasharray:4 4}
.scroll{overflow-x:auto}table{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums}th{font-size:12px;font-weight:400;color:var(--orca-muted-foreground);text-align:left;white-space:nowrap}th,td{padding:5px 14px 5px 0;border-bottom:1px solid var(--orca-border);vertical-align:top}td{min-width:64px}.cut td{border-bottom:1px dashed var(--orca-muted-foreground);color:var(--orca-muted-foreground);font-size:12px}
.metric{max-width:720px;margin:0 auto;padding:18px 20px 28px}.kinds button{flex:1 1 200px;display:grid;text-align:left;padding:9px 13px}.picked{border-color:var(--orca-primary)}.fields{align-items:flex-end;gap:12px}.score{padding:8px 0;border-top:1px solid var(--orca-border);display:grid;gap:6px}.seg button:first-child{border-radius:6px 0 0 6px}.seg button.picked{color:var(--orca-primary)}
@media(max-width:900px){.about{grid-template-columns:minmax(0,1fr);gap:0}.about>div:last-child>.box{border-top:1px solid var(--orca-border)}.mrow{grid-template-columns:minmax(0,1fr) auto;gap:2px 14px}.cap{display:none}.mrow>.n{grid-column:1;grid-row:1}.mrow>.v:nth-of-type(n){text-align:left}.mrow>.v{font-size:12px}.mrow>.strong{font-size:13px}.v i{display:inline}.tell,.tell.wide{grid-column:1/-1;font-size:12px}.two{grid-template-columns:1fr;gap:8px}}
@media(max-width:640px){main{grid-template-columns:minmax(0,1fr);grid-template-rows:auto 1fr}aside{max-height:50vh;border-bottom:1px solid var(--orca-border)}aside:has(.head):not(.open)>:not(.head){display:none}aside+section{grid-column:auto;border:0}.grip{display:none}.narrow{display:inline-block}.card{margin-left:16px}.under{margin-left:10px}.line{grid-template-columns:32px 32px 14px 1fr}}
`
