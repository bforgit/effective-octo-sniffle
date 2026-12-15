// Serve local metadata to Llama Chat and route only completions to the configured API.
(() => {
  const send = window.fetch.bind(window)
  const root = new URL('./', document.currentScript.src)
  const storage = 'llama.cloud.v2:' + root.pathname
  const saved = JSON.parse(localStorage.getItem(storage) || '{}')
  saved.key ||= sessionStorage.getItem(storage) || ''
  const configured = saved.models?.length && (!saved.needsKey || saved.key)
  const connected = configured ? Promise.resolve(saved) : new Promise(() => {})

  function request(c, path, init = {}) {
    return send(c.base + path, {
      ...init, credentials:'omit', redirect:'error', referrerPolicy:'no-referrer',
      headers:{...(c.key && {Authorization:'Bearer '+c.key}),
        ...(init.body && {'Content-Type':'application/json'})}
    })
  }

  addEventListener('DOMContentLoaded', () => {
    const panel = document.createElement('dialog')
    panel.id = 'cloud-panel'
    panel.innerHTML = `<style>
      #cloud-panel{margin:auto;padding:22px;border:1px solid #8885;border-radius:20px;max-width:min(470px,95vw);max-height:92dvh;overflow:auto;background:Canvas;color:CanvasText;font:14px/1.45 system-ui}
      #cloud-panel::backdrop{background:#12152088;backdrop-filter:blur(5px)}
      #cloud-panel :is(input:not([type=checkbox]),textarea,button){border:1px solid #8886;border-radius:10px;background:Canvas;color:CanvasText;padding:8px 10px;font:inherit}
      #cloud-panel :is(input:not([type=checkbox]),textarea){display:block;width:100%;box-sizing:border-box;margin:4px 0 10px}
      #cloud-panel label{display:block;margin-top:8px}
      #cloud-panel button{cursor:pointer}
      #cloud-panel button[type=submit]{background:CanvasText;color:Canvas}
      #cloud-panel small{display:block;opacity:.8}
      #cloud-panel footer{display:flex;gap:8px;flex-wrap:wrap;margin-top:14px}
    </style><form autocomplete="off">
    <strong style="font-size:21px">Cloud API</strong>
    <label>API base URL<input name="base" required></label>
    <label>API key (optional)<input name="key" type="password" autocomplete="off"></label>
    <label><input type="checkbox" name="remember"> Remember key on this device</label>
    <small>Use only on a trusted device. Scripts on this origin can read saved keys. Otherwise the key lasts for this tab.</small>
    <label>Model IDs · one per line or comma-separated<textarea name="ids" rows="3" required spellcheck="false"></textarea></label>
    <button type="button" id="load-list">Load models</button>
    <div hidden id="catalog"><input list="choices" placeholder="Find a model to add" name="pick"><datalist id="choices"></datalist>
    <button type="button" id="add-one">Add model</button> <button type="button" id="add-all">Add all</button></div>
    <label><input type="checkbox" name="stream"> Stream responses</label>
    <label><input type="checkbox" name="tools"> Enable MCP and browser tools</label>
    <small>Enable for tool calling and MCP. Some providers reject tools.</small>
    <p role="status" style="margin-top:8px"></p>
    <footer><button type="submit">Save & reload</button><button type="button" id="cancel-cloud">Cancel</button><button type="button" id="forget-cloud">Forget connection</button></footer>
    </form>`
    document.body.append(panel)
    const form = panel.querySelector('form')
    const {base,key,ids,remember,stream,tools,pick} = form.elements
    const status = panel.querySelector('[role=status]')
    const catalog = panel.querySelector('#catalog')
    const parse = value => [...new Set(value.split(/[,\n]/).map(x=>x.trim()).filter(Boolean))]
    function open() {
      base.value = saved.base || 'https://api.openai.com/v1'
      key.value = saved.key
      ids.value = (saved.models || []).join('\n')
      remember.checked = !!saved.remember
      tools.checked = !!JSON.parse(localStorage.getItem('LlamaUi.config') || '{}').enableMcp
      stream.checked = saved.stream !== false
      status.textContent = ''
      catalog.hidden = true
      pick.value = ''
      panel.showModal()
    }
    addEventListener('cloud-settings',open)
    addEventListener('keydown',e=>{if (e.altKey && e.code==='KeyC') {e.preventDefault();open()}})
    if (!configured) open()
    panel.oncancel = e=>{if(!configured)e.preventDefault()}
    panel.querySelector('#cancel-cloud').hidden = !configured
    panel.querySelector('#cancel-cloud').onclick = ()=>panel.close()
    panel.querySelector('#forget-cloud').onclick = ()=>{
      if (!confirm('Clear this connection and its saved key? Chat history will remain.')) return
      localStorage.removeItem(storage)
      sessionStorage.removeItem(storage)
      location.reload()
    }
    base.oninput = ()=>{key.value='';catalog.hidden=true;pick.value=''}
    function config() {
      const url = new URL(base.value.trim(),root)
      if (url.username || url.password || url.search || url.hash ||
          (url.protocol !== 'https:' && !(url.protocol==='http:' && ['localhost','127.0.0.1'].includes(url.hostname))))
        throw Error('Use an HTTPS base URL without credentials, query or fragment.')
      return {base:url.href.replace(/\/+$/,'').replace(/\/chat\/completions$/,''),key:key.value.trim(),
        models:parse(ids.value),remember:remember.checked,stream:stream.checked,tools:tools.checked}
    }
    function add(values) {
      ids.value=parse([ids.value,...values].join('\n')).join('\n')
      pick.value=''
      status.textContent=parse(ids.value).length+' models selected.'
    }
    panel.querySelector('#add-one').onclick=()=>add([pick.value])
    panel.querySelector('#add-all').onclick=()=>add(Array.from(pick.list.options,x=>x.value))
    pick.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();add([pick.value])}}
    panel.querySelector('#load-list').onclick=async ()=>{
      try {
        const c=config()
        status.textContent='Loading…'
        const response=await request(c,'/models')
        if (!response.ok) throw Error('HTTP '+response.status)
        const options=(await response.json()).data.map(({id})=>new Option(id,id))
        if(c.base!==config().base)return
        pick.list.replaceChildren(...options)
        catalog.hidden=false
        status.textContent=options.length+' available. Add individual models or all.'
        pick.focus()
      } catch(e) {status.textContent=e.message+'. You can enter model IDs manually.'}
    }
    form.onsubmit=e=>{
      e.preventDefault()
      try {
        const c=config()
        if (!c.models.length) throw Error('Enter at least one model ID.')
        const preferences=JSON.parse(localStorage.getItem('LlamaUi.config') || '{}')
        localStorage.setItem('LlamaUi.config',JSON.stringify({...preferences,enableMcp:c.tools}))
        localStorage.setItem(storage,JSON.stringify({...c,needsKey:!!c.key,key:c.remember?c.key:''}))
        sessionStorage.setItem(storage,c.remember?'':c.key)
        location.reload()
      } catch(e) {status.textContent=e.message}
    }
  })

  window.fetch = async (input,init) => {
    const url = new URL(input.url || input,document.baseURI)
    if(!url.href.startsWith(root.href))return send(input,init)
    const route=url.pathname.slice(root.pathname.length).replace(/^v1\//,'')
    if(!['props','models','models/sse','streams/lookup','health','tools','tokenize','chat/completions','slots','stream'].includes(route))
      return send(input,init)
    const c = await connected
    const json = Response.json.bind(Response)
    const id = url.searchParams.get('model')
    switch(route) {
      case 'health': return json({status:'ok'})
      case 'props': return json({role:id?'model':'router',model_path:id||'',model_alias:id||'',default_generation_settings:{n_ctx:0,params:{}},modalities:{vision:false,audio:false},total_slots:1})
      case 'models': return json({object:'list',data:c.models.map(id=>({id,object:'model',owned_by:'cloud',status:{value:'loaded'}})),models:c.models.map(id=>({name:id,model:id,capabilities:['completion','tools']}))})
      case 'models/sse': return new Response(new ReadableStream({start(controller){
        init?.signal?.addEventListener('abort',()=>controller.close(),{once:true})
      }}),{headers:{'Content-Type':'text/event-stream'}})
      case 'tools': case 'slots': case 'streams/lookup': return json([])
      case 'stream': return new Response(null,{status:404})
      case 'tokenize': return json({tokens:[]})
    }
    const req = new Request(input,init)
    const original = await req.json()
    if(original.n_predict===0)return json({choices:[]})
    const model=original.model || c.models[0]
    if(!c.models.includes(model))return json({error:{message:'Choose a saved cloud model in the chat picker.'}},{status:400})
    const body={model,stream:Boolean(c.stream && original.stream),
      messages:original.messages.map(({role,content,tool_calls,tool_call_id,reasoning_content})=>({role,content,tool_calls,tool_call_id,reasoning_content}))}
    if(original.tools?.length)body.tools=original.tools
    if(original.reasoning_effort)body.reasoning_effort=original.reasoning_effort
    try {
      const res=await request(c,'/chat/completions',{method:'POST',body:JSON.stringify(body),signal:req.signal})
      if(!res.ok || !original.stream || res.headers.get('content-type')?.includes('text/event-stream'))return res
      const data=await res.json()
      const choice=data.choices[0]
      const delta={...choice.message}
      if(delta.tool_calls)delta.tool_calls=delta.tool_calls.map((call,index)=>({...call,index}))
      return new Response('data: '+JSON.stringify({...data,choices:[{...choice,delta}]})+'\n\ndata: [DONE]\n\n',{headers:{'Content-Type':'text/event-stream'}})
    } catch(e) {
      if(req.signal.aborted)throw e
      return json({error:{message:'Cloud request failed. Check Cloud API settings and provider CORS support. '+e.message}},{status:502})
    }
  }
})()
