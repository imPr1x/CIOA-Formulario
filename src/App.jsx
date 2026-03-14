import { useState, useEffect, useMemo } from "react" // hooks de react para estado, efectos y memoización

// ─── urls y rutas de los webhooks de n8n 
const SHEETS_CSV_URL    = "https://docs.google.com/spreadsheets/d/e/2PACX-1vQAhwvqF193yb3HplzP4A1zBW42Tq7S14dZ4WimAk8ZSlIOmYu8w_sd9456iaeVyMM9ZpaYBQ5LDvu5/pub?gid=303490739&single=true&output=csv" // url pública de dim_config en google sheets como csv
const WEBHOOK_ASIS      = "/webhook/cioa-assessment" // ruta post para enviar respuestas as-is
const WEBHOOK_TOBE_GET  = "/webhook/cioa-tobe-questions" // ruta get para cargar preguntas to-be
const WEBHOOK_TOBE_POST = "/webhook/cioa-tobe-submit" // ruta post para enviar respuestas to-be
const WEBHOOK_REGISTRY  = "/webhook/cioa-registry-search" // ruta get para buscar proyectos por nombre
const WEBHOOK_RESUME    = "/webhook/cioa-asis-resume" // ruta get para cargar evaluación parcial a reanudar

// ─── catálogos estáticos del sistema 
const ROLES = [ // lista de roles disponibles para seleccionar al inicio del as-is
  "Líder de Gobierno de TI","Líder de Entrega de Soluciones",
  "Líder de Soporte a Operaciones","Líder de Operación de TI",
  "Líder de Arquitectura de TI","Líder de Relación con el Negocio",
  "Líder de Servicios Digitales","Líder de CISO",
]
const FRAMEWORKS = ["COBIT","ITIL","TOGAF","Cloud","IA","DG"] // frameworks del modelo cioa para filtrar preguntas
const NIVEL_ORDER = ["Básico","Administrado","Estandarizado","Orientado al Negocio","Estratégico"] // orden ascendente de madurez para el gate logic

// ─── utilidades generales 

function nivelIndex(nivel) { // convierte nombre de nivel en número para comparar jerarquías
  const i = NIVEL_ORDER.findIndex(n => nivel?.toLowerCase().includes(n.toLowerCase())) // busca el nivel en el array por coincidencia parcial
  return i === -1 ? 99 : i // si no encuentra el nivel devuelve 99 para que quede al final
}

function generateId(prefix) { // genera un id único con prefijo, timestamp y sufijo aleatorio
  const ts   = new Date().toISOString().replace(/[-:T.Z]/g,"").slice(0,14) // timestamp compacto sin separadores: "20260303184118"
  const rand = Math.random().toString(36).substring(2,5).toUpperCase() // 3 caracteres alfanuméricos aleatorios en mayúsculas
  return `${prefix}_${ts}_${rand}` // ejemplo: EVAL_20260303184118_BG8
}

function parseCSV(csv) { // convierte texto csv en array de objetos usando la primera fila como encabezados
  const lines   = csv.trim().split("\n") // separar el csv en líneas
  const headers = lines[0].split(",").map(h => h.replace(/"/g,"").trim()) // extraer encabezados limpiando comillas
  return lines.slice(1).map(line => { // procesar cada línea de datos
    const vals = [] // acumulador de valores de la fila
    let cur = "", inQ = false // cur = valor actual, inQ = si estamos dentro de comillas
    for (let i = 0; i < line.length; i++) { // recorrer carácter por carácter
      if (line[i]==='"'){inQ=!inQ;continue} // alternar estado de "dentro de comillas"
      if (line[i]===","&&!inQ){vals.push(cur.trim());cur=""} // coma fuera de comillas = separador de columna
      else cur+=line[i] // acumular carácter al valor actual
    }
    vals.push(cur.trim()) // agregar el último valor de la fila
    const obj = {} // objeto resultado para esta fila
    headers.forEach((h,i)=>{obj[h]=vals[i]||""}) // mapear cada valor a su encabezado correspondiente
    return obj
  })
}


// --- lógica de inferencia por gate logic =============================================================

function getInferidas(preguntaId, respuesta, todas) { // calcula qué preguntas se infieren automáticamente como no
  if (respuesta!=="NO") return {} // el gate logic solo actúa cuando la respuesta es no
  const p = todas.find(p=>p.PreguntaId===preguntaId) // buscar la pregunta que se acaba de responder
  if (!p) return {} // si no se encuentra la pregunta no hay nada que inferir
  const nAct = nivelIndex(p.NivelMadurez) // nivel de madurez de la pregunta respondida
  const inf  = {} // objeto donde se acumularán las preguntas inferidas
  todas.forEach(q=>{ // revisar todas las preguntas del cuestionario
    if (q.PreguntaId!==preguntaId && // no inferir la misma pregunta que se acaba de responder
        q.Capacidad===p.Capacidad && // misma capacidad organizacional
        q.Framework===p.Framework && // mismo framework
        nivelIndex(q.NivelMadurez)>nAct) // nivel superior al que se respondió no
      inf[q.PreguntaId]="NO" // marcar esta pregunta como inferida
  })
  return inf // devolver mapa de preguntaId → "NO"
}

function parseFrameworksList(str) { // convierte string "COBIT, ITIL" en array ["COBIT","ITIL"]
  if (!str || str === "Todos") return [] // si no hay frameworks o son todos, devolver array vacío
  return str.split(",").map(f=>f.trim()).filter(Boolean) // separar por coma, limpiar espacios y filtrar vacíos
}

// ─── componentes base de ui

function Shell({ children, modo }) { // contenedor principal que define el layout y color según el modo
  const badgeBg = modo==="tobe" ? "#065F46" : modo==="asis"||modo==="resume" ? "#1E40AF" : "#334155" // color del badge según modo: verde to-be, azul as-is/resume, gris selector
  const badge   = modo==="tobe" ? "TO-BE" : modo==="asis" ? "AS-IS" : modo==="resume" ? "REANUDAR" : null // texto del badge en el header
  return (
    <div style={{minHeight:"100vh",background:"#F8FAFC",fontFamily:"'Inter',system-ui,sans-serif",display:"flex",flexDirection:"column"}}>
      <div style={{background:"#fff",borderBottom:"1px solid #E2E8F0",padding:"0 32px",height:56,display:"flex",alignItems:"center",justifyContent:"space-between"}}>
        <div style={{display:"flex",alignItems:"center",gap:10}}>
          <div style={{width:28,height:28,background:badgeBg,borderRadius:6,display:"flex",alignItems:"center",justifyContent:"center",color:"#fff",fontSize:11,fontWeight:700}}>CI</div>
          <span style={{fontSize:14,fontWeight:600,color:"#1E293B"}}>CIOA Assessment</span>
          {badge && <span style={{fontSize:10,fontWeight:700,background:badgeBg,color:"#fff",padding:"2px 8px",borderRadius:99,letterSpacing:"0.06em"}}>{badge}</span>}
        </div>
        <span style={{fontSize:11,color:"#94A3B8",letterSpacing:"0.05em"}}>EVALUACIÓN DE MADUREZ DE TI</span>
      </div>
      <div style={{flex:1,display:"flex",alignItems:"center",justifyContent:"center",padding:"32px 16px"}}>{children}</div>
      <div style={{height:40,borderTop:"1px solid #E2E8F0",display:"flex",alignItems:"center",justifyContent:"center"}}>
        <span style={{fontSize:11,color:"#CBD5E1"}}>© 2026 · Evaluación confidencial</span>
      </div>
    </div>
  )
}

function Card({ children, maxWidth=480 }) { // tarjeta blanca con sombra que envuelve los formularios
  return (
    <div style={{background:"#fff",border:"1px solid #E2E8F0",borderRadius:16,padding:"36px 32px",width:"100%",maxWidth,boxShadow:"0 1px 4px rgba(0,0,0,0.06)",margin:"0 auto"}}>
      {children}
    </div>
  )
}

function BtnRespuesta({ valor, label, desc, accent, bg, border, icon, onClick }) { // botón de opción de respuesta: si, parcial o no
  return (
    <button onClick={()=>onClick(valor)} // al hacer clic llama onRespuesta con el valor correspondiente
      style={{display:"flex",alignItems:"center",gap:14,padding:"14px 16px",borderRadius:10,border:`1px solid ${border}`,background:bg,cursor:"pointer",fontFamily:"inherit",textAlign:"left",transition:"filter 0.1s"}}
      onMouseEnter={e=>e.currentTarget.style.filter="brightness(0.97)"} // efecto hover sutil al pasar el mouse
      onMouseLeave={e=>e.currentTarget.style.filter="brightness(1)"}>
      <div style={{width:36,height:36,borderRadius:8,background:"#fff",border:`1px solid ${border}`,display:"flex",alignItems:"center",justifyContent:"center",fontSize:15,color:accent,fontWeight:700,flexShrink:0}}>{icon}</div>
      <div>
        <div style={{fontSize:14,fontWeight:600,color:"#0F172A"}}>{label}</div>
        <div style={{fontSize:12,color:"#64748B",marginTop:1}}>{desc}</div>
      </div>
    </button>
  )
}

function PantallaFormulario({ preguntaActual, current, totalActivas, totalInferidas, progreso, onRespuesta, onAnterior, preguntas, modoTobe }) { // pantalla de una pregunta individual con barra de progreso
  const opciones = modoTobe // definir las opciones según si es as-is o to-be
    ? [ // opciones con lenguaje aspiracional para el to-be
        {valor:"SI",label:"Sí",desc:"Se puede lograr completamente",accent:"#16A34A",bg:"#F0FDF4",border:"#BBF7D0",icon:"✓"},
        {valor:"PARCIAL",label:"Parcial",desc:"Se puede lograr parcialmente",accent:"#D97706",bg:"#FFFBEB",border:"#FDE68A",icon:"◑"},
        {valor:"NO",label:"No",desc:"No es una prioridad aún",accent:"#DC2626",bg:"#FFF1F2",border:"#FECDD3",icon:"✗"}]
    : [ // opciones con lenguaje de estado actual para el as-is
        {valor:"SI",label:"Sí",desc:"Se cumple completamente",accent:"#16A34A",bg:"#F0FDF4",border:"#BBF7D0",icon:"✓"},
        {valor:"PARCIAL",label:"Parcial",desc:"Se cumple parcialmente",accent:"#D97706",bg:"#FFFBEB",border:"#FDE68A",icon:"◑"},
        {valor:"NO",label:"No",desc:"No se cumple",accent:"#DC2626",bg:"#FFF1F2",border:"#FECDD3",icon:"✗"}]
  return (
    <Card maxWidth={560}>
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:10}}>
        <span style={{fontSize:12,color:"#94A3B8"}}>
          Pregunta {current+1} de {totalActivas}
          {!modoTobe && totalInferidas>0 && <span style={{marginLeft:8,fontSize:11,color:"#10B981",fontWeight:600}}>· {totalInferidas} inferidas ✓</span>}
          {modoTobe && <span style={{marginLeft:8,fontSize:11,color:"#059669",fontWeight:600}}>· Evaluación TO-BE</span>}
        </span>
        <span style={{fontSize:12,color:"#94A3B8"}}>{progreso}%</span>
      </div>
      <div style={{height:4,background:"#F1F5F9",borderRadius:99,marginBottom:28,overflow:"hidden"}}>
        <div style={{height:"100%",width:`${progreso}%`,background:modoTobe?"#059669":"#1E40AF",borderRadius:99,transition:"width 0.35s ease"}}/>
      </div>
      <div style={{display:"flex",gap:6,marginBottom:18,flexWrap:"wrap"}}>
        {[preguntaActual.Framework,preguntaActual.Capacidad,preguntaActual.NivelMadurez].filter(Boolean).map(t=>( // mostrar framework, capacidad y nivel si existen
          <span key={t} style={{fontSize:11,fontWeight:600,padding:"3px 10px",borderRadius:6,background:"#F1F5F9",color:"#64748B"}}>{t}</span>
        ))}
        {modoTobe && <span style={{fontSize:11,fontWeight:600,padding:"3px 10px",borderRadius:6,background:"#D1FAE5",color:"#065F46"}}>Aspiracional</span>}
      </div>
      <p style={{fontSize:17,fontWeight:600,color:"#0F172A",lineHeight:1.5,marginBottom:28}}>{preguntaActual.Pregunta}</p>
      {!modoTobe && (()=>{ // aviso de gate logic: solo en as-is
        const n = Object.keys(getInferidas(preguntaActual.PreguntaId,"NO",preguntas)).length // calcular cuántas preguntas se inferirían si responde no
        if (!n) return null // si no hay preguntas para inferir no mostrar el aviso
        return (<div style={{background:"#FFFBEB",border:"1px solid #FDE68A",borderRadius:8,padding:"10px 14px",marginBottom:20,display:"flex",gap:10}}>
          <span>💡</span><p style={{fontSize:12,color:"#92400E",lineHeight:1.5}}>Si respondes <strong>No</strong>, omitiremos {n} pregunta{n>1?"s":""} de nivel superior en esta capacidad.</p>
        </div>)
      })()}
      {modoTobe && ( // aviso aspiracional: solo en to-be
        <div style={{background:"#ECFDF5",border:"1px solid #6EE7B7",borderRadius:8,padding:"10px 14px",marginBottom:20,display:"flex",gap:10}}>
          <span>🎯</span><p style={{fontSize:12,color:"#065F46",lineHeight:1.5}}>Responde según el estado que <strong>deseas alcanzar</strong>.</p>
        </div>
      )}
      <div style={{display:"flex",flexDirection:"column",gap:10,marginBottom:24}}>
        {opciones.map(o=><BtnRespuesta key={o.valor} {...o} onClick={onRespuesta}/>)}
      </div>
      {current>0 && <button onClick={onAnterior} style={{background:"none",border:"none",fontSize:13,color:"#94A3B8",cursor:"pointer",fontFamily:"inherit",padding:0}}>← Pregunta anterior</button>}
    </Card>
  )
}

// ─── buscador de proyectos reutilizable 

function BuscadorProyectos({ onSeleccionar, filtroEstado = null }) { // componente de búsqueda por nombre de proyecto, usado en to-be y en reanudar
  const [busqueda,   setBusqueda]   = useState("") // texto que escribe el usuario en el input
  const [resultados, setResultados] = useState(null) // null = no buscado, [] = sin resultados, [...] = con resultados
  const [searching,  setSearching]  = useState(false) // indicador de carga mientras se consulta el webhook
  const [error,      setError]      = useState("") // mensaje de error si falla la búsqueda

  const buscar = async () => { // función que consulta el webhook de registry con el texto del usuario
    if (!busqueda.trim()) return // no buscar si el input está vacío
    setSearching(true); setError("") // activar indicador de carga y limpiar errores previos
    try {
      const res = await fetch(`${WEBHOOK_REGISTRY}?proyecto=${encodeURIComponent(busqueda.trim())}`) // consultar el webhook con el texto codificado para url
      if (!res.ok) throw new Error(`HTTP ${res.status}`) // lanzar error si la respuesta no es exitosa
      const data = await res.json() // parsear la respuesta json
      let lista = data.evaluaciones || [] // extraer la lista de evaluaciones o array vacío si no hay
      if (filtroEstado) lista = lista.filter(e => filtroEstado.includes(e.Estado)) // filtrar por estado si se especificó (ej: solo "Parcial" para reanudar)
      setResultados(lista) // guardar resultados en estado
    } catch(e) { setError(`Error: ${e.message}`); setResultados([]) } // manejar error de red o parsing
    finally    { setSearching(false) } // siempre desactivar indicador de carga
  }

  return (
    <div style={{background:"#F8FAFC",border:"1px solid #E2E8F0",borderRadius:10,padding:16,marginBottom:20}}>
      <label style={{fontSize:12,fontWeight:600,color:"#475569",display:"block",marginBottom:8}}>🔍 Buscar por nombre de proyecto</label>
      <div style={{display:"flex",gap:8}}>
        <input value={busqueda} onChange={e=>setBusqueda(e.target.value)} // input controlado
          onKeyDown={e=>e.key==="Enter"&&buscar()} // permitir buscar con enter
          placeholder="Ej: Diagnóstico TI Q1 2026"
          style={{flex:1,border:"1px solid #E2E8F0",borderRadius:8,padding:"9px 12px",fontSize:13,fontFamily:"inherit",outline:"none",boxSizing:"border-box"}}/>
        <button onClick={buscar} disabled={searching||!busqueda.trim()} // deshabilitar si está buscando o el input está vacío
          style={{padding:"9px 16px",borderRadius:8,border:"none",background:busqueda.trim()?"#334155":"#E2E8F0",color:busqueda.trim()?"#fff":"#94A3B8",fontSize:13,fontWeight:600,fontFamily:"inherit",cursor:"pointer",whiteSpace:"nowrap"}}>
          {searching?"...":"Buscar"}
        </button>
      </div>
      {error && <p style={{fontSize:12,color:"#EF4444",marginTop:8}}>{error}</p>}
      {resultados !== null && ( // mostrar resultados solo si ya se hizo al menos una búsqueda
        <div style={{marginTop:12}}>
          {resultados.length===0
            ? <p style={{fontSize:12,color:"#94A3B8"}}>No se encontraron evaluaciones.</p> // mensaje cuando no hay coincidencias
            : resultados.map(r=>( // renderizar una tarjeta por cada evaluación encontrada
              <button key={r.EvalId} onClick={()=>onSeleccionar(r)} // al hacer clic pasar el objeto completo al padre
                style={{width:"100%",display:"flex",justifyContent:"space-between",alignItems:"center",padding:"10px 12px",marginBottom:6,borderRadius:8,border:"1px solid #E2E8F0",background:"#fff",cursor:"pointer",fontFamily:"inherit",textAlign:"left"}}
                onMouseEnter={e=>e.currentTarget.style.background="#F8FAFC"} // hover sutil
                onMouseLeave={e=>e.currentTarget.style.background="#fff"}>
                <div>
                  <div style={{fontSize:13,fontWeight:600,color:"#0F172A"}}>{r.Proyecto}</div>
                  <div style={{fontSize:11,color:"#94A3B8"}}>{r.Rol} · {r.Estado}
                    {r.FrameworksCompletados && ` · Completados: ${r.FrameworksCompletados}`}
                  </div>
                </div>
                <span style={{fontSize:10,fontFamily:"monospace",color:"#1E40AF",background:"#EFF6FF",padding:"3px 8px",borderRadius:6,flexShrink:0,marginLeft:8}}>
                  {r.EvalId.slice(-8)}
                </span>
              </button>
            ))
          }
        </div>
      )}
    </div>
  )
}

// ─── pantalla de selección inicial ───────────────────────────────────────────

function PantallaSelector({ onSeleccionar }) { // pantalla de inicio con las tres opciones de evaluación
  return (
    <Shell modo={null}>
      <Card maxWidth={540}>
        <p style={{fontSize:11,fontWeight:700,letterSpacing:"0.08em",color:"#1E40AF",textTransform:"uppercase",marginBottom:8}}>Diagnóstico estratégico</p>
        <h1 style={{fontSize:22,fontWeight:700,color:"#0F172A",marginBottom:8,lineHeight:1.3}}>Evaluación de Capacidades de TI</h1>
        <p style={{fontSize:13,color:"#64748B",lineHeight:1.65,marginBottom:28}}>Selecciona el tipo de evaluación que deseas realizar.</p>
        <div style={{display:"flex",flexDirection:"column",gap:12}}>


          <button onClick={()=>onSeleccionar("asis")} // navegar al formulario as-is nuevo
            style={{display:"flex",alignItems:"flex-start",gap:16,padding:"18px 20px",borderRadius:12,border:"1.5px solid #DBEAFE",background:"#EFF6FF",cursor:"pointer",fontFamily:"inherit",textAlign:"left"}}
            onMouseEnter={e=>e.currentTarget.style.filter="brightness(0.97)"}
            onMouseLeave={e=>e.currentTarget.style.filter="brightness(1)"}>
            <div style={{width:40,height:40,borderRadius:10,background:"#1E40AF",display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0,fontSize:18}}>📋</div>
            <div>
              <div style={{display:"flex",alignItems:"center",gap:8,marginBottom:4}}>
                <span style={{fontSize:15,fontWeight:700,color:"#1E40AF"}}>AS-IS</span>
                <span style={{fontSize:10,fontWeight:700,background:"#1E40AF",color:"#fff",padding:"1px 7px",borderRadius:99}}>Nueva evaluación</span>
              </div>
              <p style={{fontSize:13,color:"#3B5BAD",lineHeight:1.55,margin:0}}>Inicia una evaluación del estado actual. Puedes elegir evaluar frameworks específicos o todos.</p>
            </div>
          </button>


          <button onClick={()=>onSeleccionar("resume")} // navegar al formulario de reanudación
            style={{display:"flex",alignItems:"flex-start",gap:16,padding:"18px 20px",borderRadius:12,border:"1.5px solid #E2E8F0",background:"#F8FAFC",cursor:"pointer",fontFamily:"inherit",textAlign:"left"}}
            onMouseEnter={e=>e.currentTarget.style.filter="brightness(0.97)"}
            onMouseLeave={e=>e.currentTarget.style.filter="brightness(1)"}>
            <div style={{width:40,height:40,borderRadius:10,background:"#475569",display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0,fontSize:18}}>🔄</div>
            <div>
              <div style={{display:"flex",alignItems:"center",gap:8,marginBottom:4}}>
                <span style={{fontSize:15,fontWeight:700,color:"#475569"}}>Reanudar AS-IS</span>
                <span style={{fontSize:10,fontWeight:700,background:"#475569",color:"#fff",padding:"1px 7px",borderRadius:99}}>Evaluación parcial</span>
              </div>
              <p style={{fontSize:13,color:"#64748B",lineHeight:1.55,margin:0}}>Continúa una evaluación incompleta. Los nuevos resultados se vincularán al mismo EvalId original.</p>
            </div>
          </button>


          <button onClick={()=>onSeleccionar("tobe")} // navegar al formulario to-be
            style={{display:"flex",alignItems:"flex-start",gap:16,padding:"18px 20px",borderRadius:12,border:"1.5px solid #A7F3D0",background:"#ECFDF5",cursor:"pointer",fontFamily:"inherit",textAlign:"left"}}
            onMouseEnter={e=>e.currentTarget.style.filter="brightness(0.97)"}
            onMouseLeave={e=>e.currentTarget.style.filter="brightness(1)"}>
            <div style={{width:40,height:40,borderRadius:10,background:"#059669",display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0,fontSize:18}}>🎯</div>
            <div>
              <div style={{display:"flex",alignItems:"center",gap:8,marginBottom:4}}>
                <span style={{fontSize:15,fontWeight:700,color:"#059669"}}>TO-BE</span>
                <span style={{fontSize:10,fontWeight:700,background:"#059669",color:"#fff",padding:"1px 7px",borderRadius:99}}>Estado deseado</span>
              </div>
              <p style={{fontSize:13,color:"#065F46",lineHeight:1.55,margin:0}}>Evalúa a dónde quieres llegar. Requiere haber completado el AS-IS primero.</p>
            </div>
          </button>

        </div>
        <p style={{fontSize:11,color:"#CBD5E1",textAlign:"center",marginTop:20}}>El AS-IS debe completarse antes del TO-BE</p>
      </Card>
    </Shell>
  )
}

// ─── formulario as-is y reanudación ──────────────────────────────────────────

function FormularioASIS({ onVolver, modoResumen = false }) { // maneja tanto el as-is nuevo como la reanudación según modoResumen
  const [step,             setStep]             = useState("intro") // pantalla actual: intro, form, review, submitting, done, error
  const [proyecto,         setProyecto]         = useState("") // nombre del proyecto ingresado por el usuario
  const [rol,              setRol]              = useState("") // rol seleccionado por el usuario
  const [evalIdOriginal,   setEvalIdOriginal]   = useState("") // evalid de la evaluación que se está reanudando
  const [fwYaCompletados,  setFwYaCompletados]  = useState([]) // frameworks completados en sesiones anteriores
  const [frameworksFiltro, setFrameworksFiltro] = useState([]) // frameworks seleccionados para esta sesión
  const [todasPreguntas,   setTodasPreguntas]   = useState([]) // todas las preguntas del rol cargadas desde sheets
  const [preguntas,        setPreguntas]        = useState([]) // preguntas filtradas por frameworks seleccionados
  const [respuestas,       setRespuestas]       = useState({}) // mapa preguntaId → respuesta para las contestadas manualmente
  const [inferidas,        setInferidas]        = useState({}) // mapa preguntaId → "NO" para las inferidas por gate logic
  const [current,          setCurrent]          = useState(0) // índice de la pregunta actual en la cola
  const [evalId,           setEvalId]           = useState(() => generateId("EVAL")) // id único de esta evaluación, generado una sola vez
  const [loading,          setLoading]          = useState(false) // indicador de carga del csv de preguntas
  const [errorMsg,         setErrorMsg]         = useState("") // mensaje de error visible al usuario

  const esReanudacion = modoResumen && !!evalIdOriginal // true solo cuando es reanudación y ya se cargó el evalid original

  const handleSeleccionarEvaluacion = async (registro) => { // se llama cuando el usuario selecciona una evaluación parcial del buscador
    setEvalIdOriginal(registro.EvalId) // guardar el evalid original para reutilizarlo al enviar
    setEvalId(registro.EvalId) // usar el mismo evalid para que las respuestas queden bajo el mismo registro
    setProyecto(registro.Proyecto) // pre-llenar nombre del proyecto
    setRol(registro.Rol) // pre-llenar rol, esto dispara la carga del csv
    const yaHechos = parseFrameworksList(registro.FrameworksCompletados) // convertir string de frameworks completados a array
    setFwYaCompletados(yaHechos) // guardar para excluirlos de los chips disponibles
    setErrorMsg("") // limpiar errores anteriores
  }

  // CARGA DE PREGUNTAS INICIAL - PANTALLA INICIAL
  useEffect(() => { // cargar preguntas desde sheets cuando cambia el rol
    if (!rol) return // no cargar si no hay rol seleccionado
    setLoading(true) // mostrar indicador de carga
    fetch(SHEETS_CSV_URL) // descargar el csv público de dim_config
      .then(r=>r.text()) // obtener el texto del csv
      .then(csv=>{
        const rows = parseCSV(csv) // convertir csv a array de objetos
        const seen = new Set() // set para deduplicar por preguntaId
        const filtradas = rows
          .filter(r=>r.Rol?.trim()===rol.trim()&&r.PreguntaId&&r.Pregunta) // filtrar por rol y campos obligatorios
          .filter(r=>{if(seen.has(r.PreguntaId))return false;seen.add(r.PreguntaId);return true}) // deduplicar preguntas
          .sort((a,b)=>{ // ordenar por framework, capacidad y nivel de madurez
            if(a.Framework!==b.Framework)return a.Framework.localeCompare(b.Framework)
            if(a.Capacidad!==b.Capacidad)return a.Capacidad.localeCompare(b.Capacidad)
            return nivelIndex(a.NivelMadurez)-nivelIndex(b.NivelMadurez) // menor nivel primero para que el gate logic funcione
          })
        setTodasPreguntas(filtradas) // guardar todas las preguntas del rol
        setLoading(false) // ocultar indicador de carga
      })
      .catch(()=>{setErrorMsg("No se pudieron cargar las preguntas.");setLoading(false)}) // manejo de error de red
  },[rol]) // re-ejecutar cuando cambia el rol

  useEffect(() => { // filtrar preguntas por frameworks seleccionados
    if (!todasPreguntas.length) return // esperar a que haya preguntas cargadas
    const filtradas = frameworksFiltro.length>0
      ? todasPreguntas.filter(p=>frameworksFiltro.includes(p.Framework)) // solo los frameworks seleccionados
      : todasPreguntas // sin filtro = todas las preguntas del rol
    setPreguntas(filtradas) // actualizar preguntas visibles
    setRespuestas({}) // resetear respuestas al cambiar el filtro
    setInferidas({}) // resetear inferidas al cambiar el filtro
    setCurrent(0) // volver a la primera pregunta
  },[todasPreguntas, frameworksFiltro]) // re-ejecutar cuando cambian preguntas o filtros

  const toggleFramework = (fw) => { // alternar selección de un framework en los chips
    setFrameworksFiltro(prev=>prev.includes(fw)?prev.filter(f=>f!==fw):[...prev,fw]) // si ya está lo quita, si no está lo agrega
  }

  const frameworksDisponibles = todasPreguntas.length>0 // calcular qué frameworks mostrar en los chips
    ? FRAMEWORKS.filter(fw=>{
        const count = todasPreguntas.filter(p=>p.Framework===fw).length // contar preguntas de este framework para el rol
        if (!count) return false // no mostrar frameworks sin preguntas para este rol
        if (esReanudacion && fwYaCompletados.includes(fw)) return false // en reanudación ocultar los ya completados
        return true
      })
    : FRAMEWORKS // si no hay preguntas cargadas mostrar todos (deshabilitados visualmente)

  const cola           = useMemo(()=>preguntas.filter(p=>!inferidas[p.PreguntaId]),[preguntas,inferidas]) // preguntas pendientes = todas menos las inferidas
  const preguntaActual = cola[current] // pregunta que se muestra ahora
  const totalActivas   = cola.length // total de preguntas que el usuario debe contestar
  const totalInferidas = Object.keys(inferidas).length // total de preguntas saltadas por gate logic
  const progreso       = totalActivas>0 ? Math.round((current/totalActivas)*100) : 0 // porcentaje de avance para la barra

  const handleRespuesta = (valor) => { // procesar la respuesta del usuario y avanzar a la siguiente pregunta
    const p         = preguntaActual // la pregunta que acaba de responder
    const newResp   = {...respuestas,[p.PreguntaId]:valor} // agregar esta respuesta al mapa
    const nuevasInf = getInferidas(p.PreguntaId,valor,preguntas) // calcular nuevas inferencias por gate logic
    const allInf    = {...inferidas,...nuevasInf} // combinar inferidas anteriores con las nuevas
    setRespuestas(newResp) // actualizar estado de respuestas
    setInferidas(allInf) // actualizar estado de inferidas
    const nuevaCola = preguntas.filter(p2=>!allInf[p2.PreguntaId]) // recalcular cola sin las nuevas inferidas
    if (current+1 < nuevaCola.length) setCurrent(current+1) // avanzar a la siguiente pregunta disponible
    else setStep("review") // si no quedan preguntas ir a la pantalla de revisión
  }

  const frameworksEstasSesion      = frameworksFiltro.length>0 ? frameworksFiltro : FRAMEWORKS.filter(fw=>todasPreguntas.some(p=>p.Framework===fw)) // frameworks que se evalúan en esta sesión
  const frameworksTotalesCubiertos = [...new Set([...fwYaCompletados,...frameworksEstasSesion])] // unión de completados anteriores + esta sesión
  const todosLosFw                 = FRAMEWORKS.filter(fw=>todasPreguntas.some(p=>p.Framework===fw)) // frameworks que existen para este rol
  const estaCompleto               = frameworksFiltro.length===0 || todosLosFw.every(fw=>frameworksTotalesCubiertos.includes(fw)) // true si se cubrieron todos los frameworks del rol



  // MANDAMOS EL JSON AL WEBHOOK DE N8N ==============================================

  const handleSubmit = async () => { // enviar las respuestas al webhook de n8n
    setStep("submitting") // mostrar pantalla de carga
    const todasRespuestas = [ // combinar respuestas manuales e inferidas en un solo array
      ...Object.entries(respuestas).map(([PreguntaId,Respuesta])=>({PreguntaId,Respuesta,Inferida:false})), // respondidas manualmente
      ...Object.entries(inferidas).map(([PreguntaId,Respuesta])=>({PreguntaId,Respuesta,Inferida:true})), // inferidas por gate logic
    ]
    try {
      const res = await fetch(WEBHOOK_ASIS,{ // llamar al webhook as-is de n8n
        method:"POST",
        headers:{"Content-Type":"application/json"},
        body: JSON.stringify({
          EvalId:                    evalId, // id único de esta evaluación
          Proyecto:                  proyecto, // nombre del proyecto
          Rol:                       rol, // rol del evaluador
          Frameworks:                frameworksEstasSesion, // frameworks evaluados en esta sesión
          FechaRespuesta:            new Date().toISOString(), // timestamp del envío
          EsReanudacion:             esReanudacion, // flag para que n8n sepa si actualizar el estado como reanudando
          FrameworksYaCompletados:   fwYaCompletados.join(", "), // frameworks completados antes de esta sesión
          FrameworksCompletadosTotal: frameworksTotalesCubiertos.join(", "), // acumulado total incluyendo esta sesión
          EsCompleto:                estaCompleto, // flag para que n8n sepa si marcar como completado o parcial
          respuestas:                todasRespuestas, // array de todas las respuestas
        }),
      })
      if (!res.ok) throw new Error(`HTTP ${res.status}`) // lanzar error si n8n respondió con error
      setStep("done") // mostrar pantalla de éxito
    } catch(e) {
      setErrorMsg(`Error al enviar: ${e.message}`) // guardar mensaje de error
      setStep("error") // mostrar pantalla de error
    }
  }

  const siCount  = Object.values(respuestas).filter(r=>r==="SI").length // conteo de respuestas sí para el resumen
  const parCount = Object.values(respuestas).filter(r=>r==="PARCIAL").length // conteo de respuestas parcial
  const noCount  = Object.values(respuestas).filter(r=>r==="NO").length // conteo de respuestas no
  const canStart = proyecto && rol && preguntas.length>0 && !loading // condición para habilitar el botón de comenzar

  // ── pantalla de introducción
  if (step==="intro") return (
    <Shell modo={esReanudacion?"resume":"asis"}>
      <Card maxWidth={560}>
        <p style={{fontSize:11,fontWeight:700,letterSpacing:"0.08em",color:esReanudacion?"#475569":"#1E40AF",textTransform:"uppercase",marginBottom:8}}>
          {esReanudacion ? "Reanudar AS-IS · Evaluación parcial" : "AS-IS · Nueva evaluación"}
        </p>
        <h1 style={{fontSize:22,fontWeight:700,color:"#0F172A",marginBottom:8,lineHeight:1.3}}>
          {esReanudacion ? "Continuar evaluación" : "Evaluación de Capacidades de TI"}
        </h1>
        <p style={{fontSize:13,color:"#64748B",lineHeight:1.65,marginBottom:24}}>
          {esReanudacion
            ? "Los resultados se agregarán a tu evaluación original bajo el mismo ID."
            : "Completa los datos para iniciar la evaluación."}
        </p>


        {modoResumen && !evalIdOriginal && (
          <>
            <BuscadorProyectos // buscador de evaluaciones parciales
              onSeleccionar={handleSeleccionarEvaluacion} // callback para cuando el usuario elige una evaluación
              filtroEstado={["Parcial","En progreso","Reanudando"]} // solo mostrar evaluaciones incompletas
            />
            <p style={{fontSize:12,color:"#94A3B8",textAlign:"center",marginBottom:20}}>— o ingresa el ID directamente —</p>
            <label style={{fontSize:12,fontWeight:600,color:"#475569",display:"block",marginBottom:6}}>ID de evaluación AS-IS</label>
            <div style={{display:"flex",gap:8,marginBottom:20}}>
              <input placeholder="EVAL_20260226143022_A3F"
                style={{flex:1,border:"1px solid #E2E8F0",borderRadius:8,padding:"10px 12px",fontSize:13,fontFamily:"monospace",outline:"none",boxSizing:"border-box"}}
                onBlur={async e=>{ // cuando el usuario sale del input buscar el registro en n8n
                  const id = e.target.value.trim()
                  if (!id) return // no hacer nada si está vacío
                  try {
                    const res = await fetch(`${WEBHOOK_RESUME}?evalId=${encodeURIComponent(id)}`) // llamar al webhook resume con el id
                    const data = await res.json()
                    if (data.evaluacion) handleSeleccionarEvaluacion(data.evaluacion) // si encontró el registro cargarlo
                    else setErrorMsg("ID no encontrado en el registro.") // mostrar error si no existe
                  } catch { setErrorMsg("No se pudo verificar el ID.") }
                }}/>
            </div>
          </>
        )}


        {(!modoResumen || evalIdOriginal) && (
          <>

            {esReanudacion && (
              <div style={{background:"#F1F5F9",border:"1px solid #E2E8F0",borderRadius:10,padding:"12px 16px",marginBottom:20}}>
                <p style={{fontSize:12,fontWeight:600,color:"#475569",marginBottom:6}}>Evaluación a reanudar</p>
                {[["Proyecto",proyecto],["Rol",rol],["EvalId original",evalIdOriginal],["Frameworks completados",fwYaCompletados.join(", ")||"Ninguno"]].map(([k,v])=>( // mostrar resumen de datos cargados
                  <div key={k} style={{display:"flex",justifyContent:"space-between",fontSize:12,padding:"3px 0",borderBottom:"1px solid #E2E8F0"}}>
                    <span style={{color:"#64748B"}}>{k}</span>
                    <span style={{fontWeight:600,color:"#0F172A",fontFamily:k==="EvalId original"?"monospace":"inherit",fontSize:k==="EvalId original"?11:12}}>{v}</span>
                  </div>
                ))}
              </div>
            )}


            {!esReanudacion && (
              <>
                <label style={{fontSize:12,fontWeight:600,color:"#475569",display:"block",marginBottom:6}}>Nombre del proyecto</label>
                <input value={proyecto} onChange={e=>setProyecto(e.target.value)} // input controlado
                  placeholder="Ej: Diagnóstico TI Q1 2026"
                  style={{width:"100%",border:"1px solid #E2E8F0",borderRadius:8,padding:"10px 12px",fontSize:13,fontFamily:"inherit",color:"#0F172A",outline:"none",marginBottom:20,boxSizing:"border-box"}}/>
              </>
            )}


            {!esReanudacion && (
              <>
                <label style={{fontSize:12,fontWeight:600,color:"#475569",display:"block",marginBottom:8}}>Tu rol</label>
                <div style={{display:"flex",flexDirection:"column",gap:6,marginBottom:20}}>
                  {ROLES.map(r=>( // renderizar un botón por cada rol disponible
                    <button key={r} onClick={()=>setRol(r)} // seleccionar este rol
                      style={{display:"flex",alignItems:"center",gap:10,padding:"10px 14px",borderRadius:8,fontSize:13,cursor:"pointer",textAlign:"left",fontFamily:"inherit",border:rol===r?"1.5px solid #1E40AF":"1px solid #E2E8F0",background:rol===r?"#EFF6FF":"#fff",color:rol===r?"#1E40AF":"#334155",fontWeight:rol===r?600:400}}>
                      <div style={{width:7,height:7,borderRadius:"50%",background:rol===r?"#1E40AF":"#CBD5E1",flexShrink:0}}/>
                      {r}
                      {rol===r&&!loading&&todasPreguntas.length>0&&( // mostrar badge con conteo solo cuando está seleccionado y cargado
                        <span style={{marginLeft:"auto",fontSize:11,background:"#DBEAFE",color:"#1E40AF",padding:"2px 8px",borderRadius:99,fontWeight:600}}>{todasPreguntas.length} preguntas</span>
                      )}
                    </button>
                  ))}
                </div>
              </>
            )}


            {todasPreguntas.length>0 && (
              <div style={{marginBottom:24}}>
                <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:8}}>
                  <label style={{fontSize:12,fontWeight:600,color:"#475569"}}>
                    {esReanudacion ? "Frameworks pendientes" : "Frameworks a evaluar"}
                    {!esReanudacion && <span style={{marginLeft:6,fontSize:11,fontWeight:400,color:"#94A3B8"}}>(opcional — vacío = todos)</span>}
                  </label>
                  {frameworksFiltro.length>0 && !esReanudacion && ( // botón limpiar solo en nueva y si hay selección
                    <button onClick={()=>setFrameworksFiltro([])} style={{fontSize:11,color:"#94A3B8",background:"none",border:"none",cursor:"pointer",fontFamily:"inherit"}}>Limpiar</button>
                  )}
                </div>
                <div style={{display:"flex",flexWrap:"wrap",gap:8}}>
                  {frameworksDisponibles.map(fw=>{ // renderizar chip por cada framework disponible
                    const count    = todasPreguntas.filter(p=>p.Framework===fw).length // contar preguntas de este framework
                    if (!count) return null // no mostrar si no hay preguntas
                    const selected = frameworksFiltro.includes(fw) // si está seleccionado
                    const color    = esReanudacion ? "#475569" : "#1E40AF" // color según modo
                    const bgSel    = esReanudacion ? "#F1F5F9" : "#EFF6FF"
                    const borderSel = esReanudacion ? "1.5px solid #475569" : "1.5px solid #1E40AF"
                    return (
                      <button key={fw} onClick={()=>toggleFramework(fw)} // alternar selección del framework
                        style={{padding:"6px 14px",borderRadius:99,fontSize:12,fontWeight:600,fontFamily:"inherit",cursor:"pointer",border:selected?borderSel:"1px solid #E2E8F0",background:selected?bgSel:"#F8FAFC",color:selected?color:"#64748B",transition:"all 0.1s"}}>
                        {fw} <span style={{marginLeft:5,fontSize:10,opacity:0.7}}>{count}</span>
                      </button>
                    )
                  })}
                </div>

                {esReanudacion && fwYaCompletados.length>0 && (
                  <div style={{marginTop:10,display:"flex",flexWrap:"wrap",gap:6}}>
                    <span style={{fontSize:11,color:"#94A3B8"}}>Ya completados:</span>
                    {fwYaCompletados.map(fw=>( // mostrar cada framework ya hecho con ícono de check
                      <span key={fw} style={{fontSize:11,fontWeight:600,padding:"3px 10px",borderRadius:99,background:"#F0FDF4",color:"#16A34A",border:"1px solid #BBF7D0"}}>✓ {fw}</span>
                    ))}
                  </div>
                )}
                {frameworksFiltro.length>0 && ( // mostrar resumen de selección cuando hay frameworks elegidos
                  <p style={{fontSize:12,color:esReanudacion?"#475569":"#1E40AF",marginTop:8,fontWeight:500}}>
                    ✓ {preguntas.length} preguntas · {frameworksFiltro.join(", ")}
                    {esReanudacion && !estaCompleto && <span style={{color:"#D97706",marginLeft:6}}>· Aún quedarán frameworks pendientes</span>}
                    {esReanudacion &&  estaCompleto && <span style={{color:"#16A34A",marginLeft:6}}>· Completará la evaluación</span>}
                  </p>
                )}
              </div>
            )}
          </>
        )}

        {loading  && <p style={{fontSize:13,color:"#94A3B8",textAlign:"center",marginBottom:12}}>Cargando preguntas...</p>}
        {errorMsg && <p style={{fontSize:13,color:"#EF4444",marginBottom:12}}>{errorMsg}</p>}

        <button onClick={()=>{setCurrent(0);setStep("form")}} disabled={!canStart} // avanzar al formulario si todo está listo
          style={{width:"100%",padding:"12px",borderRadius:10,border:"none",background:canStart?(esReanudacion?"#475569":"#1E40AF"):"#E2E8F0",color:canStart?"#fff":"#94A3B8",fontSize:14,fontWeight:600,fontFamily:"inherit",cursor:canStart?"pointer":"not-allowed",marginBottom:10}}>
          {esReanudacion ? "Continuar evaluación →" : "Comenzar evaluación →"}
        </button>
        <button onClick={onVolver} style={{width:"100%",background:"none",border:"none",fontSize:13,color:"#94A3B8",cursor:"pointer",fontFamily:"inherit",padding:"6px"}}>← Volver</button>
      </Card>
    </Shell>
  )

  // ── pantalla de formulario pregunta por pregunta 
  if (step==="form"&&preguntaActual) return (
    <Shell modo={esReanudacion?"resume":"asis"}>
      <PantallaFormulario preguntaActual={preguntaActual} current={current} totalActivas={totalActivas}
        totalInferidas={totalInferidas} progreso={progreso} onRespuesta={handleRespuesta}
        onAnterior={()=>setCurrent(c=>c-1)} preguntas={preguntas} modoTobe={false}/>
    </Shell>
  )

  // ── pantalla de revisión antes de enviar 
  if (step==="review") return (
    <Shell modo={esReanudacion?"resume":"asis"}>
      <Card>
        <p style={{fontSize:11,fontWeight:700,letterSpacing:"0.08em",color:esReanudacion?"#475569":"#1E40AF",textTransform:"uppercase",marginBottom:8}}>Todo listo</p>
        <h2 style={{fontSize:20,fontWeight:700,color:"#0F172A",marginBottom:6}}>Revisar y enviar</h2>
        <p style={{fontSize:13,color:"#64748B",marginBottom:24}}>Confirma los datos antes de enviar.</p>
        <div style={{background:"#F8FAFC",border:"1px solid #E2E8F0",borderRadius:10,padding:"16px 18px",marginBottom:20}}>
          {[ // tabla de resumen con los datos de la evaluación
            ["Proyecto",               proyecto],
            ["Rol",                    rol],
            esReanudacion ? ["EvalId original", evalIdOriginal] : null, // solo en reanudación
            ["Frameworks esta sesión", frameworksEstasSesion.join(", ")||"Todos"],
            esReanudacion ? ["Completados total", frameworksTotalesCubiertos.join(", ")] : null, // solo en reanudación
            ["Respondidas",            `${Object.keys(respuestas).length} preguntas`],
            ["Inferidas (gate logic)", `${totalInferidas} omitidas automáticamente`],
            ["Estado final",           estaCompleto ? "AS-IS Completado" : "Parcial"],
            ["ID evaluación",          evalId],
          ].filter(Boolean).map(([k,v])=>( // filtrar los null del array
            <div key={k} style={{display:"flex",justifyContent:"space-between",padding:"6px 0",borderBottom:"1px solid #E2E8F0",fontSize:13}}>
              <span style={{color:"#64748B"}}>{k}</span>
              <span style={{fontWeight:600,color:k==="Inferidas (gate logic)"?"#10B981":k==="Estado final"?(estaCompleto?"#16A34A":"#D97706"):"#0F172A",textAlign:"right",maxWidth:"60%",fontFamily:k.includes("ID")||k.includes("EvalId")?"monospace":"inherit",fontSize:k.includes("ID")||k.includes("EvalId")?11:13}}>{v}</span>
            </div>
          ))}
        </div>
        <div style={{display:"flex",gap:8,marginBottom:24}}>
          {[
            {n:siCount,        label:"Sí",       color:"#16A34A",bg:"#F0FDF4",border:"#BBF7D0"},
            {n:parCount,       label:"Parcial",  color:"#D97706",bg:"#FFFBEB",border:"#FDE68A"},
            {n:noCount,        label:"No",       color:"#DC2626",bg:"#FFF1F2",border:"#FECDD3"},
            {n:totalInferidas, label:"Inferidas",color:"#10B981",bg:"#F0FDF4",border:"#6EE7B7"},
          ].map(({n,label,color,bg,border})=>(
            <div key={label} style={{flex:1,background:bg,border:`1px solid ${border}`,borderRadius:10,padding:"12px 8px",textAlign:"center"}}>
              <div style={{fontSize:22,fontWeight:700,color}}>{n}</div>
              <div style={{fontSize:10,fontWeight:600,color,opacity:0.8}}>{label}</div>
            </div>
          ))}
        </div>
        <button onClick={handleSubmit} // enviar la evaluación a n8n
          style={{width:"100%",padding:"12px",borderRadius:10,border:"none",background:esReanudacion?"#475569":"#1E40AF",color:"#fff",fontSize:14,fontWeight:600,fontFamily:"inherit",cursor:"pointer",marginBottom:10}}>
          Enviar evaluación →
        </button>
        <button onClick={()=>{setCurrent(cola.length-1);setStep("form")}} // volver a la última pregunta del formulario
          style={{width:"100%",background:"none",border:"none",fontSize:13,color:"#94A3B8",cursor:"pointer",fontFamily:"inherit",padding:"6px"}}>← Volver a revisar</button>
      </Card>
    </Shell>
  )

  // ── pantalla de carga mientras se envía 
  if (step==="submitting") return (
    <Shell modo={esReanudacion?"resume":"asis"}>
      <div style={{textAlign:"center"}}>
        <style>{`@keyframes spin{to{transform:rotate(360deg);}}`}</style>
        <div style={{fontSize:36,marginBottom:16,display:"inline-block",animation:"spin 1s linear infinite"}}>⚙</div>
        <p style={{fontSize:16,fontWeight:600,color:"#0F172A"}}>Enviando evaluación...</p>
      </div>
    </Shell>
  )

  // ── pantalla de éxito 
  if (step==="done") return (
    <Shell modo={esReanudacion?"resume":"asis"}>
      <Card maxWidth={480}>
        <div style={{textAlign:"center",marginBottom:24}}>
          <div style={{fontSize:44,marginBottom:12}}>{estaCompleto?"✅":"🔄"}</div>
          <h2 style={{fontSize:20,fontWeight:700,color:"#0F172A",marginBottom:8}}>
            {estaCompleto ? "Evaluación AS-IS completada" : "Sesión guardada correctamente"}
          </h2>
          <p style={{fontSize:13,color:"#64748B",lineHeight:1.6}}>
            {estaCompleto
              ? "Todos los frameworks han sido evaluados."
              : `Puedes continuar con los frameworks restantes: ${FRAMEWORKS.filter(fw=>todasPreguntas.some(p=>p.Framework===fw)&&!frameworksTotalesCubiertos.includes(fw)).join(", ")||"ninguno"}.`}
          </p>
        </div>
        <div style={{background:"#F8FAFC",border:"1px solid #E2E8F0",borderRadius:10,padding:"16px 18px",marginBottom:estaCompleto?20:0}}>
          {[ // resumen de la evaluación completada
            ["Proyecto",               proyecto],
            ["Rol",                    rol],
            ["Frameworks esta sesión", frameworksEstasSesion.join(", ")||"Todos"],
            ["Total completados",      frameworksTotalesCubiertos.join(", ")],
            ["Estado",                 estaCompleto?"AS-IS Completado":"Parcial"],
            ["ID evaluación",          evalId],
          ].map(([k,v])=>(
            <div key={k} style={{display:"flex",justifyContent:"space-between",padding:"5px 0",borderBottom:"1px solid #E2E8F0",fontSize:13}}>
              <span style={{color:"#64748B"}}>{k}</span>
              <span style={{fontWeight:600,color:k==="Estado"?(estaCompleto?"#16A34A":"#D97706"):k==="ID evaluación"?"#1E40AF":"#0F172A",fontFamily:k==="ID evaluación"?"monospace":"inherit",fontSize:k==="ID evaluación"?11:13}}>{v}</span>
            </div>
          ))}
        </div>
        {estaCompleto && ( // sección to-be: solo si completó todos los frameworks
          <div style={{background:"#ECFDF5",border:"1px solid #6EE7B7",borderRadius:10,padding:"16px 18px",marginBottom:16,marginTop:16}}>
            <p style={{fontSize:12,fontWeight:700,color:"#065F46",marginBottom:6}}>¿Continuar al TO-BE?</p>
            <div style={{background:"#fff",border:"1px solid #A7F3D0",borderRadius:8,padding:"8px 12px",fontFamily:"monospace",fontSize:12,color:"#065F46",marginBottom:10}}>{evalId}</div>
            <button onClick={()=>navigator.clipboard?.writeText(evalId).catch(()=>{})} // copiar evalid al portapapeles
              style={{width:"100%",padding:"9px",borderRadius:8,border:"1px solid #6EE7B7",background:"#fff",color:"#059669",fontSize:13,fontWeight:600,fontFamily:"inherit",cursor:"pointer",marginBottom:8}}>📋 Copiar ID</button>
            <button onClick={()=>window.location.href=`?tobeEvalId=${evalId}`} // redirigir al to-be con el evalid pre-llenado
              style={{width:"100%",padding:"10px",borderRadius:8,border:"none",background:"#059669",color:"#fff",fontSize:13,fontWeight:600,fontFamily:"inherit",cursor:"pointer"}}>Continuar al TO-BE →</button>
          </div>
        )}
        {!estaCompleto && ( // aviso de evaluación parcial: solo si quedó incompleta
          <div style={{background:"#FFFBEB",border:"1px solid #FDE68A",borderRadius:10,padding:"14px 16px",marginTop:16}}>
            <p style={{fontSize:12,fontWeight:600,color:"#92400E",marginBottom:4}}>Evaluación parcial guardada</p>
            <p style={{fontSize:12,color:"#92400E",lineHeight:1.55}}>Cuando quieras continuar, usa el botón "Reanudar AS-IS" en la pantalla principal y busca este proyecto por nombre.</p>
          </div>
        )}
        <p style={{textAlign:"center",fontSize:12,color:"#CBD5E1",marginTop:16}}>Puedes cerrar esta ventana.</p>
      </Card>
    </Shell>
  )

  // ── pantalla de error 
  if (step==="error") return (
    <Shell modo={esReanudacion?"resume":"asis"}>
      <Card maxWidth={400}>
        <div style={{textAlign:"center"}}>
          <div style={{fontSize:40,marginBottom:12}}>⚠️</div>
          <h2 style={{fontSize:18,fontWeight:700,color:"#0F172A",marginBottom:8}}>Error al enviar</h2>
          <p style={{fontSize:13,color:"#64748B",marginBottom:20}}>{errorMsg}</p>
          <button onClick={()=>setStep("review")} style={{padding:"10px 24px",borderRadius:8,border:"none",background:"#1E40AF",color:"#fff",fontSize:13,fontWeight:600,fontFamily:"inherit",cursor:"pointer"}}>Intentar de nuevo</button>
        </div>
      </Card>
    </Shell>
  )

  return null
}

// ─── formulario to-be 

function FormularioTOBE({ evalIdPreFill, onVolver }) { // formulario para la evaluación aspiracional
  const [step,         setStep]         = useState("intro") // pantalla actual del flujo to-be
  const [evalIdOrigen, setEvalIdOrigen] = useState(evalIdPreFill||"") // evalid del as-is origen, puede venir pre-llenado por url
  const [proyecto,     setProyecto]     = useState("") // nombre del proyecto cargado desde n8n
  const [rol,          setRol]          = useState("") // rol cargado desde n8n
  const [preguntas,    setPreguntas]    = useState([]) // preguntas aspiracionales cargadas desde curated_fact
  const [respuestas,   setRespuestas]   = useState({}) // mapa preguntaId → respuesta del to-be
  const [current,      setCurrent]      = useState(0) // índice de la pregunta actual
  const [evalId]                        = useState(()=>generateId("TOBE")) // id único del to-be, generado una sola vez
  const [loading,      setLoading]      = useState(false) // indicador de carga al consultar n8n
  const [errorMsg,     setErrorMsg]     = useState("") // mensaje de error visible al usuario

  const cargarPreguntas = async () => { // cargar preguntas inferidas del as-is desde n8n
    if (!evalIdOrigen.trim()){setErrorMsg("Ingresa el ID de tu evaluación AS-IS.");return} // validar que haya evalid
    setLoading(true); setErrorMsg("") // activar carga y limpiar errores
    try {
      const res  = await fetch(`${WEBHOOK_TOBE_GET}?evalId=${encodeURIComponent(evalIdOrigen.trim())}`) // consultar el webhook to-be get
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const data = await res.json()
      if (!data.preguntas||data.preguntas.length===0){ // validar que haya preguntas
        setErrorMsg("No se encontraron preguntas. Verifica que el ID sea correcto.")
        setLoading(false); return
      }
      setProyecto(data.preguntas[0]?.Proyecto||"") // pre-llenar proyecto con el de las preguntas
      setRol(data.preguntas[0]?.Rol||"") // pre-llenar rol con el de las preguntas
      setPreguntas(data.preguntas) // guardar preguntas aspiracionales
      setLoading(false)
    } catch(e){setErrorMsg(`Error: ${e.message}`);setLoading(false)}
  }

  const handleRespuesta = (valor) => { // guardar respuesta y avanzar a la siguiente pregunta
    setRespuestas(prev=>({...prev,[preguntas[current].PreguntaId]:valor})) // agregar esta respuesta al mapa
    if (current+1<preguntas.length) setCurrent(current+1) // avanzar si quedan preguntas
    else setStep("review") // ir a revisión si era la última
  }

  const handleSubmit = async () => { // enviar respuestas to-be al webhook de n8n
    setStep("submitting")
    try {
      const res = await fetch(WEBHOOK_TOBE_POST,{
        method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({
          EvalId:         evalId, // id único del to-be
          EvalIdOrigen:   evalIdOrigen.trim(), // vinculo con el as-is de origen
          Proyecto:       proyecto,
          Rol:            rol,
          FechaRespuesta: new Date().toISOString(),
          respuestas:     Object.entries(respuestas).map(([PreguntaId,Respuesta])=>({PreguntaId,Respuesta})), // convertir mapa a array
        }),
      })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      setStep("done")
    } catch(e){setErrorMsg(`Error: ${e.message}`);setStep("error")}
  }

  const preguntaActual = preguntas[current] // pregunta que se muestra ahora
  const totalActivas   = preguntas.length // total de preguntas aspiracionales
  const progreso       = totalActivas>0 ? Math.round((current/totalActivas)*100) : 0 // porcentaje de avance
  const siCount        = Object.values(respuestas).filter(r=>r==="SI").length // conteo sí para el resumen
  const parCount       = Object.values(respuestas).filter(r=>r==="PARCIAL").length // conteo parcial
  const noCount        = Object.values(respuestas).filter(r=>r==="NO").length // conteo no

  // ── pantalla de introducción to-be 
  if (step==="intro") return (
    <Shell modo="tobe">
      <Card maxWidth={520}>
        <p style={{fontSize:11,fontWeight:700,letterSpacing:"0.08em",color:"#059669",textTransform:"uppercase",marginBottom:8}}>TO-BE · Estado deseado</p>
        <h1 style={{fontSize:22,fontWeight:700,color:"#0F172A",marginBottom:8,lineHeight:1.3}}>Evaluación Aspiracional de TI</h1>
        <p style={{fontSize:13,color:"#64748B",lineHeight:1.65,marginBottom:24}}>Busca tu proyecto o ingresa el ID del AS-IS para continuar.</p>
        <BuscadorProyectos // buscador de evaluaciones ya completadas
          onSeleccionar={r=>{setEvalIdOrigen(r.EvalId)}} // al seleccionar pre-llenar el campo de evalid
          filtroEstado={["AS-IS Completado","Parcial"]} // solo mostrar evaluaciones con as-is listo
        />
        <label style={{fontSize:12,fontWeight:600,color:"#475569",display:"block",marginBottom:6}}>ID de tu evaluación AS-IS</label>
        <div style={{display:"flex",gap:8,marginBottom:6}}>
          <input value={evalIdOrigen} onChange={e=>setEvalIdOrigen(e.target.value)} // input controlado con el evalid
            placeholder="EVAL_20260226143022_A3F"
            style={{flex:1,border:evalIdOrigen?"1.5px solid #059669":"1px solid #E2E8F0",borderRadius:8,padding:"10px 12px",fontSize:13,fontFamily:"monospace",color:"#0F172A",outline:"none",boxSizing:"border-box"}}/>
          <button onClick={cargarPreguntas} disabled={loading||!evalIdOrigen.trim()} // deshabilitar si cargando o sin evalid
            style={{padding:"10px 16px",borderRadius:8,border:"none",background:evalIdOrigen.trim()?"#059669":"#E2E8F0",color:evalIdOrigen.trim()?"#fff":"#94A3B8",fontSize:13,fontWeight:600,fontFamily:"inherit",cursor:"pointer",whiteSpace:"nowrap"}}>
            {loading?"Cargando...":"Cargar →"}
          </button>
        </div>
        <p style={{fontSize:11,color:"#94A3B8",marginBottom:16}}>Encuéntralo en la pantalla de confirmación AS-IS o búscalo arriba.</p>
        {errorMsg && <p style={{fontSize:13,color:"#EF4444",marginBottom:16}}>{errorMsg}</p>}
        {preguntas.length>0 && ( // confirmación visual cuando las preguntas se cargaron correctamente
          <div style={{background:"#ECFDF5",border:"1px solid #6EE7B7",borderRadius:10,padding:"14px 16px",marginBottom:20}}>
            <p style={{fontSize:13,fontWeight:600,color:"#065F46",marginBottom:4}}>✓ Preguntas cargadas</p>
            <p style={{fontSize:12,color:"#059669"}}>{preguntas.length} preguntas · {proyecto} · {rol}</p>
          </div>
        )}
        <button onClick={()=>{setCurrent(0);setStep("form")}} disabled={preguntas.length===0} // avanzar solo si hay preguntas cargadas
          style={{width:"100%",padding:"12px",borderRadius:10,border:"none",background:preguntas.length>0?"#059669":"#E2E8F0",color:preguntas.length>0?"#fff":"#94A3B8",fontSize:14,fontWeight:600,fontFamily:"inherit",cursor:"pointer",marginBottom:10}}>
          Comenzar evaluación TO-BE →
        </button>
        <button onClick={onVolver} style={{width:"100%",background:"none",border:"none",fontSize:13,color:"#94A3B8",cursor:"pointer",fontFamily:"inherit",padding:"6px"}}>← Volver</button>
      </Card>
    </Shell>
  )

  // ── pantalla de formulario to-be pregunta por pregunta
  if (step==="form"&&preguntaActual) return (
    <Shell modo="tobe">
      <PantallaFormulario preguntaActual={preguntaActual} current={current} totalActivas={totalActivas}
        totalInferidas={0} progreso={progreso} onRespuesta={handleRespuesta} // to-be no tiene inferidas
        onAnterior={()=>setCurrent(c=>c-1)} preguntas={preguntas} modoTobe={true}/>
    </Shell>
  )

  // ── pantalla de revisión to-be 
  if (step==="review") return (
    <Shell modo="tobe">
      <Card>
        <p style={{fontSize:11,fontWeight:700,letterSpacing:"0.08em",color:"#059669",textTransform:"uppercase",marginBottom:8}}>Todo listo</p>
        <h2 style={{fontSize:20,fontWeight:700,color:"#0F172A",marginBottom:6}}>Revisar y enviar TO-BE</h2>
        <p style={{fontSize:13,color:"#64748B",marginBottom:24}}>Confirma los datos antes de enviar.</p>
        <div style={{background:"#F8FAFC",border:"1px solid #E2E8F0",borderRadius:10,padding:"16px 18px",marginBottom:20}}>
          {[["Proyecto",proyecto],["Rol",rol],["ID AS-IS origen",evalIdOrigen],["Respondidas",`${Object.keys(respuestas).length} preguntas`],["ID TO-BE",evalId]].map(([k,v])=>(
            <div key={k} style={{display:"flex",justifyContent:"space-between",padding:"6px 0",borderBottom:"1px solid #E2E8F0",fontSize:13}}>
              <span style={{color:"#64748B"}}>{k}</span>
              <span style={{fontWeight:600,color:k.includes("ID")?"#059669":"#0F172A",textAlign:"right",maxWidth:"60%",fontFamily:k.includes("ID")?"monospace":"inherit",fontSize:k.includes("ID")?11:13}}>{v}</span>
            </div>
          ))}
        </div>
        <div style={{display:"flex",gap:8,marginBottom:24}}>
          {[{n:siCount,label:"Sí",color:"#16A34A",bg:"#F0FDF4",border:"#BBF7D0"},
            {n:parCount,label:"Parcial",color:"#D97706",bg:"#FFFBEB",border:"#FDE68A"},
            {n:noCount,label:"No",color:"#DC2626",bg:"#FFF1F2",border:"#FECDD3"}
          ].map(({n,label,color,bg,border})=>(
            <div key={label} style={{flex:1,background:bg,border:`1px solid ${border}`,borderRadius:10,padding:"12px 8px",textAlign:"center"}}>
              <div style={{fontSize:22,fontWeight:700,color}}>{n}</div>
              <div style={{fontSize:10,fontWeight:600,color,opacity:0.8}}>{label}</div>
            </div>
          ))}
        </div>
        <button onClick={handleSubmit} style={{width:"100%",padding:"12px",borderRadius:10,border:"none",background:"#059669",color:"#fff",fontSize:14,fontWeight:600,fontFamily:"inherit",cursor:"pointer",marginBottom:10}}>Enviar evaluación TO-BE →</button>
        <button onClick={()=>{setCurrent(preguntas.length-1);setStep("form")}} style={{width:"100%",background:"none",border:"none",fontSize:13,color:"#94A3B8",cursor:"pointer",fontFamily:"inherit",padding:"6px"}}>← Volver a revisar</button>
      </Card>
    </Shell>
  )

  // ── pantalla de carga to-be 
  if (step==="submitting") return (
    <Shell modo="tobe"><div style={{textAlign:"center"}}>
      <style>{`@keyframes spin{to{transform:rotate(360deg);}}`}</style>
      <div style={{fontSize:36,marginBottom:16,display:"inline-block",animation:"spin 1s linear infinite"}}>⚙</div>
      <p style={{fontSize:16,fontWeight:600,color:"#0F172A"}}>Enviando TO-BE...</p>
    </div></Shell>
  )

  // ── pantalla de éxito to-be
  if (step==="done") return (
    <Shell modo="tobe"><Card maxWidth={420}>
      <div style={{textAlign:"center",marginBottom:24}}>
        <div style={{fontSize:44,marginBottom:12}}>🎯</div>
        <h2 style={{fontSize:20,fontWeight:700,color:"#0F172A",marginBottom:8}}>Evaluación TO-BE enviada</h2>
        <p style={{fontSize:13,color:"#64748B",lineHeight:1.6}}>Tu evaluación aspiracional fue guardada.</p>
      </div>
      <div style={{background:"#F8FAFC",border:"1px solid #E2E8F0",borderRadius:10,padding:"16px 18px"}}>
        {[["Proyecto",proyecto],["Rol",rol],["ID AS-IS origen",evalIdOrigen],["Respondidas",Object.keys(respuestas).length],["ID TO-BE",evalId]].map(([k,v])=>(
          <div key={k} style={{display:"flex",justifyContent:"space-between",padding:"5px 0",borderBottom:"1px solid #E2E8F0",fontSize:13}}>
            <span style={{color:"#64748B"}}>{k}</span>
            <span style={{fontWeight:600,color:k.includes("ID")?"#059669":"#0F172A",fontFamily:k.includes("ID")?"monospace":"inherit",fontSize:k.includes("ID")?11:13}}>{v}</span>
          </div>
        ))}
      </div>
      <p style={{textAlign:"center",fontSize:12,color:"#CBD5E1",marginTop:20}}>Puedes cerrar esta ventana.</p>
    </Card></Shell>
  )

  // ── pantalla de error to-be
  if (step==="error") return (
    <Shell modo="tobe"><Card maxWidth={400}>
      <div style={{textAlign:"center"}}>
        <div style={{fontSize:40,marginBottom:12}}>⚠️</div>
        <h2 style={{fontSize:18,fontWeight:700,color:"#0F172A",marginBottom:8}}>Error al enviar</h2>
        <p style={{fontSize:13,color:"#64748B",marginBottom:20}}>{errorMsg}</p>
        <button onClick={()=>setStep("review")} style={{padding:"10px 24px",borderRadius:8,border:"none",background:"#059669",color:"#fff",fontSize:13,fontWeight:600,fontFamily:"inherit",cursor:"pointer"}}>Intentar de nuevo</button>
      </div>
    </Card></Shell>
  )
  return null
}

// ─── componente raíz 

export default function App() { // punto de entrada de la aplicación
  const params      = new URLSearchParams(typeof window!=="undefined"?window.location.search:"") // leer parámetros de la url
  const tobePreFill = params.get("tobeEvalId")||"" // evalid pre-llenado cuando viene de la pantalla de éxito as-is
  const [modo, setModo] = useState(tobePreFill?"tobe":null) // si hay evalid en url ir directo al to-be

  if (modo==="asis")   return <FormularioASIS    onVolver={()=>setModo(null)} modoResumen={false}/> // as-is nueva evaluación
  if (modo==="resume") return <FormularioASIS    onVolver={()=>setModo(null)} modoResumen={true}/> // reanudación usa el mismo componente con flag
  if (modo==="tobe")   return <FormularioTOBE    evalIdPreFill={tobePreFill}  onVolver={()=>setModo(null)}/> // to-be aspiracional
  return <PantallaSelector onSeleccionar={setModo}/> // pantalla inicial de selección
}