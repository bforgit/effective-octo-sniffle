// Same-origin llama-server compatibility for the bundled chat client.
(() => {
  const nativeFetch = window.fetch.bind(window)
  const saved = JSON.parse(sessionStorage.getItem('cloud.connection') || '{}')
  let ready
  const connected = new Promise(resolve => { ready = resolve })
  if (saved.model) ready(saved)

  addEventListener('DOMContentLoaded', () => {
    const panel = document.createElement('dialog')
    panel.innerHTML = `<style>
      #cloud-panel{margin:auto;padding:26px;border:1px solid #8885;border-radius:20px;max-width:min(420px,94vw);background:Canvas;color:CanvasText;font:15px/1.5 system-ui}
      #cloud-panel::backdrop{background:#12152088;backdrop-filter:blur(5px)}
      #cloud-panel input,#cloud-panel button,#cloud-toggle{border:1px solid #8886;border-radius:10px;background:Canvas;color:CanvasText;padding:9px 12px;font:inherit}
      #cloud-panel input{display:block;width:100%;box-sizing:border-box;margin:5px 0 14px}
      #cloud-panel button,#cloud-toggle{cursor:pointer}
      #cloud-panel button[type=submit]{background:CanvasText;color:Canvas}
      #cloud-toggle{position:fixed;bottom:6px;right:8px;font:12px system-ui;z-index:999;padding:5px 9px}
    </style><form><strong style="font-size:22px">Cloud connection</strong>
    <p style="margin:8px 0 16px">Use a trusted OpenAI-compatible provider. Your key stays in this browser tab for the session and goes to the endpoint you enter.</p>
    <label>API base URL<input name="base" required placeholder="https://api.openai.com/v1"></label>
    <label>API key (optional)<input name="key" type="password" autocomplete="off"></label>
    <label>Model ID<input name="model" required list="choices" placeholder="Enter a model ID or load models"></label>
    <datalist id="choices"></datalist>
    <label><input type="checkbox" name="stream" style="display:inline;width:auto"> Stream responses</label>
    <p role="status" style="margin:10px 0"></p>
    <button type="button">Load models</button> <button type="submit">Use model</button>
    </form>`
    panel.id = 'cloud-panel'
    const toggle = document.createElement('button')
    toggle.id = 'cloud-toggle'
    toggle.textContent = 'Cloud API'
    document.body.append(panel,toggle)
    toggle.onclick = () => panel.showModal()
    const form = panel.querySelector('form')
    const {base,key,model,stream} = form.elements
    const status = panel.querySelector('[role=status]')
    base.value = saved.base || 'https://api.openai.com/v1'
    model.value = saved.model || ''
    key.value = saved.key || ''
    stream.checked = saved.stream !== false
    base.oninput = () => { key.value = ''; model.value = ''; model.list.replaceChildren() }
    function config() {
      const url = new URL(base.value.trim(),location.href)
      if (url.username || url.password || url.search || url.hash ||
        (url.protocol !== 'https:' && !['localhost','127.0.0.1'].includes(url.hostname)))
        throw Error('Use an HTTPS base URL without credentials, query or fragment.')
      return {base:url.href.replace(/\/+$/,'').replace(/\/chat\/completions$/,''),key:key.value.trim(),model:model.value.trim(),stream:stream.checked}
    }
    form.querySelector('button').onclick = async () => {
      try {
        const c = config()
        status.textContent = 'Loading…'
        const response = await request(c,'/models')
        if (!response.ok) throw Error('HTTP '+response.status)
        const options = (await response.json()).data.map(({id})=>new Option(id,id))
        model.list.replaceChildren(...options)
        status.textContent = options.length+' models available. Type to filter.'
        model.focus()
      } catch(e) { status.textContent = e.message+'. You can also enter a model ID manually.' }
    }
    form.onsubmit = e => {
      e.preventDefault()
      try {
        const c = config()
        if (!c.model) throw Error('Enter a model ID.')
        sessionStorage.setItem('cloud.connection',JSON.stringify(c))
        location.reload()
      } catch(e) { status.textContent = e.message }
    }
    if (!saved.model) panel.showModal()
  })
  function request(c,path,options={}) {
    return nativeFetch(c.base+path,{...options,credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',
      headers:{...(c.key && {Authorization:'Bearer '+c.key}),...(options.body && {'Content-Type':'application/json'})}})
  }
  window.fetch = async (input,init) => {
    const url = new URL(input.url || input,document.baseURI)
    const path = url.pathname.split('/').pop()
    if (url.origin === location.origin && url.pathname.endsWith('/v1/streams/lookup')) return Response.json([])
    if (url.origin !== location.origin || !['props','models','health','tools','tokenize','completions','slots','stream'].includes(path))
      return nativeFetch(input,init)
    const c = await connected
    const json = Response.json.bind(Response)
    switch(path) {
      case 'health': return json({status:'ok'})
      case 'props': return json({role:'model',model_path:c.model,model_alias:c.model,default_generation_settings:{n_ctx:0,params:{}},modalities:{vision:false,audio:false},total_slots:1})
      case 'models': return json({object:'list',data:[{id:c.model,object:'model',owned_by:'cloud'}],models:[{name:c.model,model:c.model}]})
      case 'tools': case 'slots': return json([])
      case 'stream': return new Response(null,{status:404})
      case 'tokenize': return json({tokens:[]})
    }
    const req = new Request(input,init)
    const original = await req.json()
    const body = {model:c.model,stream:Boolean(c.stream && original.stream),
      messages:original.messages.map(({role,content,tool_calls,tool_call_id})=>({role,content,tool_calls,tool_call_id}))}
    try {
      const res = await request(c,'/chat/completions',{method:'POST',body:JSON.stringify(body),signal:req.signal})
      if (!res.ok || !original.stream || res.headers.get('content-type')?.includes('text/event-stream')) return res
      const data = await res.json()
      const choice = data.choices[0]
      return new Response('data: '+JSON.stringify({...data,choices:[{...choice,delta:choice.message}]})+'\n\ndata: [DONE]\n\n',{headers:{'Content-Type':'text/event-stream'}})
    } catch(e) {
      if (req.signal.aborted) throw e
      return json({error:{message:'Cloud request failed. Check Cloud API settings and provider CORS support. '+e.message}},{status:502})
    }
  }
})()
