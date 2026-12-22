/* 输出布局只记录已提交的位置和宽度；拖动中的 DOM 预览不写入历史。 */
var tlHeaderBinding=null;
function tlHeaderLayoutSnapshot(){
  var position=null,width=null;
  var rawPos=localStorage.getItem('tl-header-pos'),p=null;
  try{p=JSON.parse(rawPos||'null');}catch(parseError){}
  if(p&&Number.isFinite(p.x)&&Number.isFinite(p.y))position={x:p.x,y:p.y};
  var raw=localStorage.getItem('tl-header-w');
  if(raw!==null&&Number.isFinite(Number(raw))&&Number(raw)>0)width=Number(raw);
  return JSON.stringify({position:position,width:width});
}
function tlHeaderLayoutRestore(raw){
  var before={},written=[],next;
  try{
    var s=JSON.parse(raw);
    if(!s||Array.isArray(s)||!Object.prototype.hasOwnProperty.call(s,'position')||!Object.prototype.hasOwnProperty.call(s,'width'))return false;
    if(s.position!==null&&(!s.position||!Number.isFinite(s.position.x)||!Number.isFinite(s.position.y)))return false;
    if(s.width!==null&&(!Number.isFinite(s.width)||s.width<=0))return false;
    next={'tl-header-pos':s.position===null?null:JSON.stringify({x:s.position.x,y:s.position.y}),'tl-header-w':s.width===null?null:String(s.width)};
    Object.keys(next).forEach(function(k){before[k]=localStorage.getItem(k);});
    Object.keys(next).forEach(function(k){
      if(before[k]===next[k])return;
      if(next[k]===null)localStorage.removeItem(k);else localStorage.setItem(k,next[k]);
      written.push(k);
    });
    tlInitHeaderDrag();
    if(tlHeaderLayoutSnapshot()!==JSON.stringify({position:s.position===null?null:{x:s.position.x,y:s.position.y},width:s.width}))throw new Error('标题布局读回不一致');
    return true;
  }catch(e){
    var rolledBack=true;
    written.reverse().forEach(function(k){try{
      if(localStorage.getItem(k)!==next[k]){rolledBack=false;return;}
      if(before[k]===null)localStorage.removeItem(k);else localStorage.setItem(k,before[k]);
    }catch(err){rolledBack=false;}});
    window.__ryHeaderLayoutError=String(e&&e.message||e)+(rolledBack?'；存储原值已保留':'；回滚未完整确认');
    try{tlInitHeaderDrag();}catch(renderError){}
    return false;
  }
}
function tlCommitHeaderLayout(state){
  function action(){return tlHeaderLayoutRestore(JSON.stringify(state));}
  var h=window.RyUndo;
  return h&&typeof h.transact==='function'?h.transact('layout.header',action):action();
}
window.RyTlHeaderLayout={snapshot:tlHeaderLayoutSnapshot,restore:tlHeaderLayoutRestore,commit:tlCommitHeaderLayout};

/* 三级管线简图：左上角文字区域动态重排（按宽度自动换行） */
function tlRewrapHeader(maxW){
  var segs=window._tlHeaderSegs;
  if(!segs||!segs.length)return 0;
  var x0=window._tlHeaderX0||34;
  var y0=window._tlHeaderY0||70;
  var ctn=document.getElementById('tlDiagramContent');
  var g=ctn?ctn.querySelector('#tlHeaderGroup'):null;
  if(!g)return 0;
  var lines=[],cur='';
  for(var i=0;i<segs.length;i++){
    var trial=cur?cur+'  |  '+segs[i]:segs[i];
    if(cur&&tlMeasureText(trial)>maxW){lines.push(cur);cur=segs[i];}
    else{cur=trial;}
  }
  if(cur)lines.push(cur);
  if(lines.length>4){var rest=lines.slice(1).join('  |  ');lines=[lines[0],rest];}
  /* Remove old text elements */
  var oldTexts=g.querySelectorAll('.tl-hdr-text');
  oldTexts.forEach(function(t){t.remove();});
  /* Add new text elements (insert before bg rect so bg stays behind) */
  var bg=g.querySelector('#tlHeaderBg');
  for(var j=0;j<lines.length;j++){
    var t=document.createElementNS('http://www.w3.org/2000/svg','text');
    t.setAttribute('x',x0);
    t.setAttribute('y',y0+j*18);
    t.setAttribute('text-anchor','start');
    t.setAttribute('font-size','12');
    t.setAttribute('font-weight','700');
    t.setAttribute('fill','#334155');
    t.setAttribute('class','tl-hdr-text');
    t.textContent=lines[j];
    g.insertBefore(t,bg);
  }
  /* Update bg rect */
  if(bg){
    bg.setAttribute('width',maxW+16);
    bg.setAttribute('height',lines.length*18+8);
  }
  /* Update handle position */
  var handle=g.querySelector('#tlHeaderHandle');
  if(handle){
    var hx=x0-8+maxW+16-8;
    var hy=y0-14+lines.length*18+8-8;
    handle.setAttribute('x',hx);
    handle.setAttribute('y',hy);
  }
  return lines.length;
}

/* 三级管线简图：左上角文字区域可拖动 + 宽度可调（参考系统图 zb-block 设计逻辑） */
function tlInitHeaderDrag(){
  if(tlHeaderBinding){
    tlHeaderBinding.group.removeEventListener('mousedown',tlHeaderBinding.down);
    tlHeaderBinding.handle.removeEventListener('mousedown',tlHeaderBinding.resize);
    tlHeaderBinding.group.removeEventListener('dblclick',tlHeaderBinding.reset);
    document.removeEventListener('keydown',tlHeaderBinding.key,true);
    document.removeEventListener('pointercancel',tlHeaderBinding.abort);
    tlHeaderBinding.cancel();
    tlHeaderBinding=null;
  }
  if(window._tlHdrMove)document.removeEventListener('mousemove',window._tlHdrMove);
  if(window._tlHdrUp)document.removeEventListener('mouseup',window._tlHdrUp);
  var ctn=document.getElementById('tlDiagramContent');
  if(!ctn)return;
  var svgEl=ctn.querySelector('svg');
  if(!svgEl)return;
  var hdrG=svgEl.querySelector('#tlHeaderGroup');
  if(!hdrG)return;
  var handle=svgEl.querySelector('#tlHeaderHandle');
  if(!handle)return;
  /* Clean up old listeners */
  if(window._tlHdrMove)document.removeEventListener('mousemove',window._tlHdrMove);
  if(window._tlHdrUp)document.removeEventListener('mouseup',window._tlHdrUp);
  /* A3 frame bounds */
  var svgW=1190,svgH=900,frameX=8,frameY=8,frameW=svgW-16,frameH=svgH-16;
  /* Read saved state */
  var pos={x:0,y:0};
  var hdrW=window._tlHeaderDefW||960;
  try{
    var saved=JSON.parse(tlHeaderLayoutSnapshot());
    if(saved.position)pos=saved.position;
    if(saved.width!==null)hdrW=saved.width;
  }catch(e){}
  function applyPos(){
    hdrG.setAttribute('transform','translate('+pos.x.toFixed(1)+','+pos.y.toFixed(1)+')');
  }
  function getScale(){
    var rect=svgEl.getBoundingClientRect();
    return rect.width>0?svgW/rect.width:1;
  }
  /* Initial apply: re-wrap to saved width then position */
  tlRewrapHeader(hdrW);
  applyPos();
  /* Dragging (mousedown on header group, excluding handle) */
  var dragStart=null,selectionBefore=null;
  function headerDown(e){
    if(e.button!==0)return;
    if(e.target===handle||(e.target.closest&&e.target.closest('#tlHeaderHandle')))return;
    e.preventDefault();
    var scale=getScale();
    dragStart={x:e.clientX,y:e.clientY,ox:pos.x,oy:pos.y,scale:scale};
    selectionBefore=document.body.style.userSelect;
    document.body.style.userSelect='none';
  }
  hdrG.addEventListener('mousedown',headerDown);
  /* Resize (mousedown on handle) */
  var resizeStart=null;
  function resizeDown(e){
    if(e.button!==0)return;
    e.preventDefault();
    e.stopPropagation();
    var scale=getScale();
    resizeStart={x:e.clientX,y:e.clientY,ow:hdrW,scale:scale};
    selectionBefore=document.body.style.userSelect;
    document.body.style.userSelect='none';
  }
  handle.addEventListener('mousedown',resizeDown);
  /* Combined move handler */
  window._tlHdrMove=function(ev){
    if(dragStart){
      var s=dragStart.scale;
      pos.x=dragStart.ox+(ev.clientX-dragStart.x)*s;
      pos.y=dragStart.oy+(ev.clientY-dragStart.y)*s;
      /* Clamp within A3 frame (rough bounds) */
      pos.x=Math.max(-20,Math.min(frameW-100,pos.x));
      pos.y=Math.max(-50,Math.min(frameH-30,pos.y));
      applyPos();
    }
    if(resizeStart){
      var s2=resizeStart.scale;
      var dx=(ev.clientX-resizeStart.x)*s2;
      hdrW=Math.max(200,Math.min(svgW-60,resizeStart.ow+dx));
      tlRewrapHeader(hdrW);
    }
  };
  window._tlHdrUp=function(){
    if(!dragStart&&!resizeStart)return;
    var changed=dragStart?(pos.x!==dragStart.ox||pos.y!==dragStart.oy):hdrW!==resizeStart.ow;
    dragStart=resizeStart=null;
    document.body.style.userSelect=selectionBefore;
    selectionBefore=null;
    if(changed)tlCommitHeaderLayout({position:{x:pos.x,y:pos.y},width:hdrW});
  };
  document.addEventListener('mousemove',window._tlHdrMove);
  document.addEventListener('mouseup',window._tlHdrUp);
  /* Double-click resets position + width */
  function resetHeader(e){
    e.stopPropagation();
    e.preventDefault();
    tlCommitHeaderLayout({position:null,width:null});
  }
  hdrG.addEventListener('dblclick',resetHeader);
  function abortHeader(){
    if(!dragStart&&!resizeStart)return false;
    if(dragStart)pos={x:dragStart.ox,y:dragStart.oy};
    if(resizeStart)hdrW=resizeStart.ow;
    dragStart=resizeStart=null;
    document.body.style.userSelect=selectionBefore;selectionBefore=null;
    tlRewrapHeader(hdrW);applyPos();
    return true;
  }
  function headerKey(e){
    if(e.defaultPrevented||e.isComposing)return;
    if((e.key==='Escape'||((e.ctrlKey||e.metaKey)&&!e.shiftKey&&!e.altKey&&String(e.key).toLowerCase()==='z'))&&abortHeader()){
      e.preventDefault();e.stopImmediatePropagation();
    }
  }
  document.addEventListener('keydown',headerKey,true);
  document.addEventListener('pointercancel',abortHeader);
  tlHeaderBinding={group:hdrG,handle:handle,down:headerDown,resize:resizeDown,reset:resetHeader,key:headerKey,abort:abortHeader,cancel:function(){
    if(selectionBefore!==null)document.body.style.userSelect=selectionBefore;
    dragStart=resizeStart=null;selectionBefore=null;
  }};
}

