import { test } from 'node:test';
import assert from 'node:assert/strict';
import { testBundle } from './bundle.mjs';
import { runInNewContext } from 'node:vm';

const bundle = await testBundle();
function load(storage = new Map(), fetch, hooks = {}, environment = {}) {
  const React = {
    Component: class {}, memo: f => f, useMemo: f => f(), useEffect() {},
    useState: initial => [typeof initial === 'function' ? initial() : initial, () => {}],
    useRef: current => ({current}), createElement(type, props, ...children) {
      const {LibrarySection, LibraryButton, Breadcrumbs} = ctx.pluginTests;
      if (type === LibrarySection || type === LibraryButton || type === Breadcrumbs) return type(props);
      return {type, props, children: children.flat()};
    },
    ...hooks,
  };
  const ctx = {
    URL, URLSearchParams, fetch, queueMicrotask, document:{title:'Stash'},
    window: {innerWidth: 1400, innerHeight: 800, location: new URL('http://local/plugins/stash-tier-maker'),
      PluginApi: { React, register: {route() {}}, patch: {before() {}, after() {}} }},
    localStorage: {getItem: k => storage.get(k) ?? null, setItem: (k,v) => storage.set(k,v)},
    ...environment,
  };
  runInNewContext(bundle, ctx);
  return { ...ctx.pluginTests, document: ctx.document };
}

test('theme sampling respects overrides, refreshes the mounted scope and disconnects on unmount', () => {
  const events = { addEventListener() {}, removeEventListener() {} };
  const colors = new Map([['--primary', '#137cbd']]);
  const root = {
    getPropertyValue: (key) => colors.get(key) || '',
    style: { setProperty: (key, value) => colors.set(key, value) },
    toggleAttribute(key, value) {
      this[key] = value;
    },
  };
  const body = { backgroundColor: 'rgb(31, 36, 39)', color: 'rgb(241, 241, 241)', append() {} };
  const card = { backgroundColor: 'rgba(0, 0, 0, 0.34)' };
  const button = { backgroundColor: 'rgb(224, 165, 38)', color: 'rgb(29, 21, 0)' };
  let changed, frame;
  const { useThemeRef } = load(
    undefined,
    undefined,
    {},
    {
      document: {
        head: events,
        body,
        documentElement: {},
        createElement: () => ({ style: {}, append() {}, remove() {} }),
      },
      getComputedStyle: (el) =>
        el === root
          ? root
          : el.className === 'card'
            ? card
            : el.className === 'btn btn-primary'
              ? button
              : body,
      matchMedia: () => events,
      MutationObserver: class {
        constructor(fn) {
          changed = fn;
        }
        observe() {}
        disconnect() {
          changed = null;
        }
      },
      requestAnimationFrame(fn) {
        frame = fn;
        return 1;
      },
      cancelAnimationFrame() {
        frame = null;
      },
    },
  );
  const ref = useThemeRef();
  assert.equal(changed, undefined);
  ref(root);
  assert.equal(root.style.colorScheme, 'dark');
  assert.equal(colors.get('--uw-button'), button.backgroundColor);
  assert.equal(colors.get('--uw-button-text'), button.color);
  assert.match(colors.get('--uw-card'), /34%.*var\(--uw-bg\)/);
  body.backgroundColor = 'rgb(245, 245, 245)';
  body.color = 'rgb(30, 30, 30)';
  card.backgroundColor = 'rgb(48, 64, 77)';
  colors.set('--primary', '#00ff88');
  colors.set('--secondary', '#ff8844');
  changed();
  frame();
  assert.equal(root.style.colorScheme, 'light');
  assert.equal(colors.get('--uw-page'), body.backgroundColor);
  assert.equal(colors.get('--uw-ink'), body.color);
  assert.equal(colors.get('--uw-secondary'), '#ff8844');
  for (const token of ['--uw-card', '--uw-button', '--uw-button-text']) assert.equal(colors.get(token), '');
  colors.set('--primary', '#137cbd');
  colors.set('--bs-primary', '#ccff33');
  changed();
  frame();
  assert.equal(colors.get('--uw-button-text'), '');
  changed();
  ref(null);
  assert.equal(frame, null);
  assert.equal(changed, null);
});

const sample = [
  {group:'scenes',name:'View 10',id:'v10'},
  {group:'scenes',name:'View 2',id:'v2'},
  {group:'scenes',name:'Z',id:'a',directory:true},
  {group:'scenes',name:'Inbox',id:'b',directory:true,parent:'a'},
  {group:'scenes',name:'With a filter',id:'v3',parent:'b',subjects:[{kind:'tag',id:'41',name:'Long takes'}]},
  {group:'performers',name:'Long takes',id:'v4'},
];
const ids = items => Array.from(items, item=>item.id);
const options = {path:{},groups:[],ready:true,home:true,entries:sample};

test('save and move offer the same paths and exclude other libraries', () => {
  const lib = load();
  const group = 'scenes';
  const folders = [
    { id: 'a', name: 'Z', kind: group },
    { id: 'b', name: 'Inbox', kind: group, parent: 'a' },
    { id: 'c', name: 'Drafts', kind: group },
    { id: 'd', name: 'Elsewhere', kind: 'performers' },
  ];
  const index = lib.libraryIndex([
    ...folders.map((f) => ({ ...f, directory: true, group: f.kind })),
    { id: 'v', name: 'A saved view', group },
  ]);
  const saved = lib.folderChoices(folders, group);
  assert.deepEqual(Array.from(saved, ([, path]) => path), ['Drafts', 'Z', 'Z / Inbox']);
  assert.deepEqual(lib.folderPaths(index, group), saved);
});

test('the sidebar tree highlights the folder while browsing and only the child once opened', () => {
  const lib=load();
  const group = 'scenes';
  for (const home of [true,false]) {
    const entries=sample.map(x=>({...x,group,active:!home&&x.id==='v3'}));
    const browser=lib.useLibraryBrowser({...options,home,entries,path:{[group]:'b'},
      groups:[{id:group,label:'Library',glyph:'scene'}]});
    const pane=lib.LibraryPane({browser,side:true});
    const highlighted=[], current=[];
    function visit(node) {
      if (node?.props?.className?.split(' ').includes('lb-current')) highlighted.push(node.props.key);
      if (node?.props?.['aria-current']==='page') current.push(node.props.title);
      node?.children?.flat().forEach(visit);
    }
    visit(pane);
    assert.deepEqual(highlighted,[home?'b':'v3']);
    assert.deepEqual(current,[home?'Inbox, 1':'With a filter']);
  }
});
test('folder paths, natural sorting and recursive search respect group boundaries', () => {
  const lib=load(), index=lib.libraryIndex(sample);
  const rows=(tree,folded=[],search='',folder='')=>Array.from(
    lib.visibleEntries(index,'scenes',folder,tree,new Set(folded),search),r=>r.x.id);
  assert.deepEqual(rows(false),['a','v2','v10']);
  assert.deepEqual(rows(true),['a','b','v3','v2','v10']);
  assert.deepEqual(rows(true,['a']),['a','v2','v10']);
  assert.deepEqual(rows(false,[],'','b'),['v3']);
  assert.deepEqual(rows(true,['a'],'long takes'),['v3']);
  assert.deepEqual(ids(lib.libraryIndex(sample,true).children.get('scenes')),['a','v10','v2']);
  assert.equal(lib.folderChoices(sample.filter(x=>x.directory)).find(([id])=>id==='b')[1],'Z / Inbox');
  const path=lib.readLibraryPath('?scenes=a&performers=b&saved=../&tab=wrong');
  assert.equal(lib.libraryQuery(path),'scenes=a&performers=b');
});
test('range selection, nested moves and impossible drops', () => {
  const lib=load(), index=lib.libraryIndex(sample);
  const order=['a','b','v3','v2','v10'];
  const selected=lib.selectLibraryRange(order,['a'],'a','v2',true,false);
  assert.deepEqual([...selected],['a','b','v3','v2']);
  assert.deepEqual([...lib.selectLibraryRange(order,selected,'a','v3',false,true)],['a','b','v2']);
  const items=lib.moveRoots(index,selected);
  assert.deepEqual(ids(items),['a','v2']);
  assert.ok(!lib.canFile(index,items,'scenes','b'));
  assert.ok(!lib.canFile(index,items,'performers',''));
  assert.ok(!lib.canFile(index,items,'scenes',''));
  assert.ok(lib.canFile(index,lib.moveRoots(index,['v2']),'scenes','b'));
});
test('artwork takes only positive subjects in artwork priority order', () => {
  const lib=load();
  const [view]=lib.entries({views:[{kind:'scenes',name:'Import',id:'v',filters:{
    performers:[{id:'2',name:'Robin'}], tags:[{id:'10',name:'Archive'}],
    base:{performers:{modifier:'EXCLUDES',value:['1']},studios:{modifier:'INCLUDES',value:['4','5'],excludes:['5']},
      NOT:{tags:{modifier:'INCLUDES_ALL',value:['8']}}}
  }}]},'scenes','v');
  assert.deepEqual(ids(view.subjects),['2','4','10']);
});
test('mosaics skip missing and broken tag images, retain placeholders and cap miniatures at two', () => {
  const lib=load();
  const branch=Array.from({length:500},(_,id)=>({kind:'studio',id:String(id)}));
  assert.equal(lib.artworkBatch(branch,4,new Set()).length,4);
  const subjects=['studio','tag','performer','tag','tag','tag','tag'].map((kind,i)=>({kind,id:String(i)}));
  for (const x of subjects) {
    const path=['/studio/0?default=true','https://outside.test/img',null,'/missing','/ok','/last','/extra'][+x.id];
    lib.artCache.set(lib.artKey(x),{record:{...x,image_path:path}});
  }
  const pieces=n=>Array.from(lib.mosaicPieces(subjects,n,new Set(['http://local/missing'])),x=>x.src);
  assert.deepEqual(pieces(2),['','']);
  assert.deepEqual(pieces(4),['','','http://local/ok','http://local/last']);
  assert.equal(lib.mosaicPieces([subjects[1]],4,new Set()).length,0);
});
test('both panes batch local image requests', async () => {
  const calls = [];
  const lib = load(undefined, async (url, options) => {
    assert.equal(url, '/graphql');
    const { variables } = JSON.parse(options.body);
    calls.push(variables.ids);
    const rows = variables.ids.map((id) => ({ id, name: 'Local ' + id }));
    return { ok: true, json: async () => ({ data: { matches: { rows } } }) };
  });
  const a = { kind: 'performer', id: '7' },
    b = { kind: 'performer', id: '8' };
  await Promise.all([[a], [a, b]].map((items) => new Promise((resolve) => lib.requestArt(items, resolve))));
  assert.deepEqual(calls, [['7', '8']]);
});

function elements(node, match) {
  if(!node || typeof node!=='object')return [];
  return [...(match(node)?[node]:[]),...(node.children||[]).flat().flatMap(child=>elements(child,match))];
}
test('Covers interleaves folder and view tiles in one grid per group',()=>{
  const lib=load(), group='scenes';
  const entries=sample.map(x=>({...x,group}));
  const browser=lib.useLibraryBrowser({...options,entries,groups:[{id:group,label:'Library',glyph:'scene'}]});
  for(const side of [true,false]){
    const pane=lib.LibraryPane({browser:{...browser,sidebar:'covers'},side});
    const grids=elements(pane,n=>n.props?.className?.split(' ').includes('lb-grid'));
    assert.equal(grids.length,1);
    assert.deepEqual(Array.from(grids[0].children,t=>t.props.key),['a','v4','v2','v10']);
    assert.ok(elements(grids[0].children[0],n=>n.props?.className==='lb-art lb-symbol').length);
  }
});

test('plugin titles follow the current folder and view and release the title on navigation',()=>{
  const title = 'Tier Maker';
  const effects=[];
  const lib=load(new Map(),undefined,{useEffect:fn=>effects.push(fn)});
  function show(props){
    effects.length=0;
    lib.useLibraryBrowser({...options,title,groups:[{id:'scenes'}],...props});
    const cleanups=effects.map(fn=>fn());
    return ()=>cleanups.forEach(fn=>fn?.());
  }
  const home=show({});
  assert.equal(lib.document.title,title+' — Stash');
  home();
  const folder=show({path:{scenes:'b'}});
  assert.equal(lib.document.title,'Inbox — '+title+' — Stash');
  folder();
  const view=show({home:false,pageTitle:'A & B'});
  assert.equal(lib.document.title,'A & B — '+title+' — Stash');
  view();
  assert.equal(lib.document.title,'Stash');
  const leave=show({home:false,pageTitle:'Renamed'});
  lib.document.title='Another page';
  leave();
  assert.equal(lib.document.title,'Another page');
});

test('the title editor save on Enter or blur and cancel on Escape',()=>{
  let editing=false;
  const saved=[];
  const lib=load(new Map(),undefined,{useState:()=>[editing,next=>{editing=next;}]});
  const render=()=>lib.EditableTitle({title:'Original',locked:false,rename:name=>saved.push(name)});
  for(const [value,key] of [['Cancelled','Escape'],['  ','Enter'],['Original','Enter'],[' New ','Enter'],['Next',null]]){
    const button=render();
    assert.equal(button.type,'button');
    assert.equal(button.children[1].type,'svg');
    button.props.onClick();
    const input=render();
    assert.equal(input.type,'input');
    const currentTarget={value,blur:()=>input.props.onBlur({currentTarget})};
    if(key)input.props.onKeyDown({key,currentTarget,preventDefault(){},stopPropagation(){}});
    else currentTarget.blur();
    assert.equal(editing,false);
  }
  assert.deepEqual(saved,['New','Next']);
});

test('chips use entity names, choices and comparison symbols',()=>{
  const {ruleText}=load();
  assert.equal(ruleText({type:'choice',label:'Orientation',options:{LANDSCAPE:'Landscape'}},
    {value:['LANDSCAPE']}),'Landscape');
  const people={type:'entity',label:'Performers'};
  assert.equal(ruleText(people,{value:[{name:'Alex'}]}),'Alex');
  assert.equal(ruleText(people,{op:'all',value:[{name:'Alex'},{name:'Sam'}],exclude:[{name:'Kim'}]}),
    'Alex and Sam, excluding Kim');
  assert.equal(ruleText({type:'number',label:'Play count'},{op:'LESS_THAN',value:3}),'Play count < 3');
  assert.equal(ruleText({type:'text',label:'Title'},{op:'INCLUDES',value:'Live'}),'Title contains Live');
});

test('one Add filter menu searches every unused field, supports keyboard choice and dismisses cleanly',()=>{
  let state=[],cursor=0,picked;
  const ui=load(new Map(),undefined,{
    useLayoutEffect(){},
    useState(initial){const i=cursor++;return [state[i]??initial,v=>{state[i]=v;}];}
  });
  const fields=ui.remainingFields(['performer','studio','tag','title','date','duration','orientation']
    .map(key=>({key,label:key})),[{field:'tag'}]);
  assert.deepEqual(Array.from(fields,f=>f.key),['date','duration','orientation','performer','studio','title']);
  function render(){cursor=0;return ui.FieldPicker({fields,pick:f=>{picked=f.key;},onOpen(){}});}
  const input=()=>render().children.find(el=>el?.props?.role==='combobox').props;
  const options=()=>render().children.find(el=>el?.props?.role==='listbox').children.filter(Boolean);
  const press=key=>input().onKeyDown({key,preventDefault(){},stopPropagation(){}});
  assert.equal(input()['aria-expanded'],false);
  input().onClick();
  assert.equal(options().length,6);
  press('ArrowDown');press('Enter');
  assert.equal(picked,'duration');
  assert.equal(input()['aria-expanded'],false);
  input().onChange({target:{value:'TIT'}});
  assert.equal(options().length,1);
  press('Escape');
  assert.equal(input().value,'');
  assert.equal(picked,'duration');
  input().onClick();options().at(-1).props.onClick();
  assert.equal(picked,'title');
});

test('filter dropdowns stay anchored and fit the visible viewport above a mobile keyboard',()=>{
  const {dropdownPosition}=load();
  const anchor={top:100,bottom:136,left:740,right:970,width:230};
  const body={bottom:540};
  const down=dropdownPosition(anchor,body,true,null);
  assert.equal(down.top,'140px');
  assert.equal(parseFloat(down.left)+parseFloat(down.width),anchor.right);
  const add=dropdownPosition(anchor,body,false,null);
  assert.equal(add.left,'740px');
  const viewport={offsetLeft:30,offsetTop:110,width:300,height:330};
  for(const entity of [true,false]){
    const up=dropdownPosition({...anchor,top:350,bottom:386},body,entity,viewport);
    assert.equal(up.top,'auto');
    assert.equal(up.bottom,'454px');
    assert.ok(parseFloat(up.maxHeight)<350-viewport.offsetTop);
    assert.ok(parseFloat(up.left)>=viewport.offsetLeft);
    assert.ok(parseFloat(up.left)+parseFloat(up.width)<=viewport.offsetLeft+viewport.width);
    const covered=dropdownPosition({...anchor,top:520,bottom:556},body,entity,viewport);
    assert.ok(800-parseFloat(covered.bottom)<=viewport.offsetTop+viewport.height);
    assert.ok(parseFloat(covered.maxHeight)<viewport.height);
  }
});

test('saved filters offer a differing name immediately and require opt-in to apply it', () => {
  let cursor, applied;
  const state = [];
  const ui = load(new Map(), undefined, {
    useLayoutEffect() {},
    useState(initial) {
      const i = cursor++;
      return [state[i] ?? initial, (value) => { state[i] = value; }];
    },
  });
  const source = {
    fields: [{ key: 'title', label: 'Title', type: 'text' }],
    suggest: () => 'Festival scenes',
  };
  const rules = [{ field: 'title', op: 'INCLUDES', value: 'Festival' }];
  function render(currentName) {
    cursor = 0;
    return ui.FilterEditor({ source, rules, currentName, apply: (...args) => { applied = args; } });
  }
  const offers = (tree) => elements(tree, (n) => n.props?.className === 'vf-suggestion');
  const apply = (tree) => elements(tree, (n) => n.children?.[0] === 'Apply')[0].props.onClick();
  assert.equal(offers(render('Festival scenes')).length, 0);
  assert.equal(offers(render(undefined)).length, 0);
  const editor = render('My picks');
  const [checkbox] = elements(offers(editor)[0], (n) => n.props?.type === 'checkbox');
  assert.equal(checkbox.props.checked, false);
  apply(editor);
  assert.equal(applied[1], undefined);
  checkbox.props.onChange({ target: { checked: true } });
  apply(render('My picks'));
  assert.equal(applied[1], 'Festival scenes');
  assert.deepEqual(structuredClone(applied[0]), rules);
});

test('entity chips open one floating picker and Escape leaves the draft intact',()=>{
  const fields=['performer','studio','tag'].map(key=>({key,label:key,type:'entity'}));
  const rules=fields.map(f=>({field:f.key,op:'any',value:[{id:'a',name:'Alex'}]}));
  const source={fields,suggest:()=>'A'};
  for(const {key} of fields){
    let state=[],cursor=0;
    const ui=load(new Map(),undefined,{
      useLayoutEffect(){},
      useState(initial){const i=cursor++;return [state[i]??initial,v=>{state[i]=v;}];}
    });
    function render(){cursor=0;return ui.FilterEditor({rules,source,focus:key,close:assert.fail,apply:assert.fail});}
    const dialog=render();
    const [button]=elements(dialog,n=>n.props?.['aria-expanded']);
    const pickers=elements(dialog,n=>n.type===ui.EntityPicker);
    assert.equal(pickers.length,1);
    const menu=ui.EntityPicker(pickers[0].props);
    assert.equal(button.props['aria-label'],'Choose '+key);
    assert.equal(button.props['aria-controls'],menu.props.id);
    assert.equal(menu.props.popover,'manual');
    menu.props.onKeyDown({key:'Escape',preventDefault(){},stopPropagation(){}});
    const closed=render();
    assert.equal(elements(closed,n=>n.type===ui.EntityPicker).length,0);
    assert.equal(elements(closed,n=>n.props?.['data-rule']).length,3);
  }
});
