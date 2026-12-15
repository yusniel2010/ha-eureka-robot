/* Local Eureka card. Telemetry and commands come exclusively from HA entities. */
const EUREKA_ICONS = {
  play:'M9 5l11 7-11 7z', pause:'M8 5v14M16 5v14', stop:'M6 6h12v12H6z',
  dock:'M3 11l9-8 9 8M5 10v11h14V10M9 21v-7h6v7',
  battery:'M3 7h16v10H3zM22 10v4M6 10h8v4H6z',
  chevron:'M9 5l7 7-7 7', alert:'M12 3L2 21h20L12 3zM12 9v5M12 17v1',
  wash:'M5 15a7 7 0 0012 4M19 9A7 7 0 007 5M17 15v4h4M7 9V5H3',
  dry:'M3 8h12a3 3 0 10-3-3M3 12h17M3 16h12a3 3 0 11-3 3',
  bin:'M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7M14 10v7',
  water:'M12 3S5 11 5 15a7 7 0 0014 0c0-4-7-12-7-12z',
};
const EUREKA_STATION_STATES = {
  idle:'Standby', charging:'Charging', filling_water:'Filling water', washing:'Washing mops',
  drying:'Drying mops', air_drying:'Air-drying mops', error:'Station error', charged:'Fully charged',
  sleeping:'Sleeping', self_cleaning:'Cleaning the tray', emptying:'Emptying dust',
  cutting_hair:'Cutting hair', waiting_to_charge:'Waiting to charge', draining:'Draining water',
};
const EUREKA_FAULTS = {
  "battery_low": "Battery low",
  "bumper_stuck": "Bumper stuck",
  "cannot_leave_station": "Cannot leave the station",
  "carpet_while_mopping": "Carpet detected while mopping",
  "cliff_sensor_blocked": "Cliff sensor blocked",
  "dust_bin_missing": "Dust bin missing",
  "hair_cut_failed": "Hair cutting failed",
  "mapping_fault": "Mapping fault",
  "mop_disc_dropped": "Mop disc dropped",
  "mop_disc_stuck": "Mop disc stuck",
  "narrow_area": "Stuck in a narrow area",
  "no_go_zone": "Started in a no-go zone",
  "none": "No fault",
  "overheated": "Robot too hot",
  "radar_blocked": "Radar blocked",
  "radar_cover_stuck": "Radar cover stuck",
  "radar_error": "Radar error",
  "radar_stuck": "Radar stuck",
  "recharge_failed": "Recharging failed",
  "relocation_failed": "Relocation failed",
  "robot_failure": "Robot failure",
  "roller_brush_stuck": "Roller brush stuck",
  "side_brush_stuck": "Side brush stuck",
  "tilted": "Robot tilted",
  "trapped": "Robot trapped",
  "unknown": "Unknown fault",
  "wheel_stuck": "Wheel stuck",
  "wheel_suspended": "Wheel suspended",
  "air_dry_failed": "Mop air-drying failed",
  "clean_tank_overfull": "Clean water tank overfull",
  "drainage_fault": "Drainage fault",
  "dust_bag_full": "Dust bag full",
  "dust_bag_missing": "Dust bag missing",
  "dust_collection_failed": "Dust collection failed",
  "heater_fault": "Heater fault",
  "mop_disc_misplaced": "Mop disc not installed properly",
  "mop_wash_failed": "Mop wash failed",
  "self_cleaning_fault": "Self-cleaning fault",
  "station_bluetooth": "Station Bluetooth not connected",
  "station_communication": "Robot–station communication fault",
  "task_interrupted": "Task cannot continue",
  "wash_tray_full": "Wash tray full",
  "wash_tray_misplaced": "Wash tray not installed properly",
  "waste_tank_full": "Dirty water tank full",
  "water_filling_fault": "Water filling fault",
  "water_tank_empty": "Clean water tank empty"
};
const EUREKA_OPTIONS = {
  vacuum_and_mop:'Vacuum and mop', vacuum:'Vacuum', mop:'Mop', vacuum_then_mop:'Vacuum then mop',
  every_clean:'Every clean', every_3_cleans:'Every 3 cleans', every_5_cleans:'Every 5 cleans',
  every_10_m2:'Every 10 m²', every_12_m2:'Every 12 m²', every_15_m2:'Every 15 m²',
  hot_2h:'Hot air · 2 hours', hot_3h:'Hot air · 3 hours', air_6h:'Air drying · 6 hours',
  off:'Off', soft:'Quiet', normal:'Normal', high:'High', low:'Low', max:'Max',
};
const eurekaIcon = name => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${EUREKA_ICONS[name] || EUREKA_ICONS.wash}"/></svg>`;

class EurekaRobotCard extends HTMLElement {
  constructor() {
    super(); this.attachShadow({mode:'open'});
    this._busy=false; this._rooms=new Set(); this._repeats=1; this._panels={};
  }
  static getConfigElement() { return document.createElement('eureka-robot-card-editor'); }
  static getStubConfig(hass) {
    return {entity:Object.values(hass?.entities || {}).find(e=>e.entity_id.startsWith('vacuum.') && e.platform==='eureka_robot')?.entity_id || ''};
  }
  setConfig(config) {
    if (config.entity && !config.entity.startsWith('vacuum.')) throw new Error('Select a vacuum entity');
    if (this._config?.entity!==config.entity) {
      this._rooms.clear(); this._panels={}; this._error=''; this._picking=false; this._pendingFocus=undefined;
      this.shadowRoot.replaceChildren();
    }
    this._config={...config}; this.render();
  }
  _related() {
    const h=this._hass, device=h?.entities?.[this._config?.entity]?.device_id;
    return Object.values(h?.entities || {}).filter(e=>device && e.device_id===device && e.platform==='eureka_robot');
  }
  _signature() {
    const h=this._hass, id=this._config?.entity;
    if (!h || !id) return '';
    // Include actual state/attributes: registry changes and renamed entities also matter.
    const ids=[...new Set([id,...this._related().map(e=>e.entity_id)])];
    return JSON.stringify(ids.map(e=>[e,h.states[e]]));
  }
  set hass(hass) {
    this._hass=hass;
    const sig=this._signature();
    if (sig===this._sig) return;
    if (this._picking) { this._stale=true; return; }
    this.render();
  }
  _pickDone() { this._picking=false; if (this._stale) { this._stale=false; this.render(); } }
  _pickerKey(event) {
    if([' ', 'Enter', 'ArrowDown', 'ArrowUp', 'Home', 'End', 'PageDown', 'PageUp'].includes(event.key))this._picking=true;
    else if(event.key==='Escape')this._pickDone();
  }
  getCardSize() { return 11+Object.values(this._panels).filter(Boolean).length*2; }
  render() {
    try { this._render(); }
    catch (err) { console.error('eureka-robot-card',err); this._sig=undefined; }
  }
  _fmt(state) {
    // Card copy stays English, independently of the HA profile language.
    if(['robot_fault','station_fault'].includes(state?.attributes?.eureka_role) && EUREKA_FAULTS[state.state])return EUREKA_FAULTS[state.state];
    const text=String(state?.state ?? 'Unknown').replaceAll('_',' ');
    return text.charAt(0).toUpperCase()+text.slice(1);
  }
  _render() {
    if (!this._hass || !this._config) return;
    const h=this._hass, root=this.shadowRoot;
    const focused=root.activeElement?.dataset.focus || (!this._busy && this._pendingFocus);
    for (const panel of root.querySelectorAll('details')) this._panels[panel.dataset.panel]=panel.open;
    this._sig=this._signature(); this._stale=false;
    if (!this._config.entity) {
      root.innerHTML='<ha-card style="display:block;padding:24px">Select a Eureka vacuum in the card editor.</ha-card>'; return;
    }
    const s=h.states[this._config.entity];
    const offline=!s || ['unavailable','unknown'].includes(s.state);
    const features=s?.attributes.supported_features || 0;
    const related=this._related();
    const find=role=>related.find(e=>h.states[e.entity_id]?.attributes.eureka_role===role)?.entity_id;
    const entity=role=>h.states[find(role)];
    const known=e=>e && !['unknown','unavailable'].includes(e.state);
    const station=entity('station_status');
    const stationText=known(station) ? EUREKA_STATION_STATES[station.state] || this._fmt(station) : '';
    const stationBusy=known(station) && !['idle','charging','charged','sleeping','waiting_to_charge'].includes(station.state);
    root.innerHTML=`<style>
      :host{display:block;--e-accent:var(--primary-color,#326d50);--e-text:var(--primary-text-color,#222c27);--e-muted:var(--secondary-text-color,#737e76);--e-surface:var(--secondary-background-color,#f3f6f2);--e-line:var(--divider-color,#e5eae3);font-family:var(--ha-font-family-body,var(--paper-font-body1_-_font-family,system-ui,sans-serif))}*{box-sizing:border-box}
      ha-card{display:block;padding:24px;border-radius:var(--ha-card-border-radius,24px);background:var(--ha-card-background,var(--card-background-color,#fff));color:var(--e-text);overflow:hidden;border:var(--ha-card-border-width,1px) solid var(--ha-card-border-color,var(--e-line));box-shadow:var(--ha-card-box-shadow,none)}
      header{display:flex;justify-content:space-between;align-items:center;gap:12px}header>div:first-child{min-width:0}h2{font-size:14px;font-weight:650;margin:0;overflow-wrap:anywhere}.eyebrow{font-size:11px;color:var(--e-muted);margin:5px 0 0}.battery-wrap{display:flex;gap:5px;align-items:center;font-size:12px;color:var(--e-muted);flex-shrink:0}.battery-wrap svg{width:20px;height:20px}.battery{font-variant-numeric:tabular-nums}
      .hero{display:flex;align-items:center;justify-content:space-between;gap:12px;margin:24px 0}.hero>div:first-child{min-width:0}.state{font-size:clamp(24px,7vw,30px);font-weight:650;letter-spacing:-.8px;line-height:1.15;margin:0;overflow-wrap:anywhere}.substate{color:var(--e-muted);font-size:12px;line-height:1.5;margin:8px 0 0;overflow-wrap:anywhere}.dot{display:inline-block;width:6px;height:6px;border-radius:50%;background:var(--e-accent);margin-right:6px}.robot{width:88px;height:88px;flex-shrink:0;border-radius:50%;background:var(--e-surface);display:grid;place-items:center}.robot svg{width:64px;height:64px;color:var(--e-accent)}
      .metrics{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0;background:var(--e-surface);padding:16px 18px;border-radius:16px;margin:0 0 18px}.metric+.metric{border-left:1px solid var(--e-line);padding-left:20px}.metric strong{display:block;font-size:24px;line-height:1.2;letter-spacing:-.5px;font-weight:600;font-variant-numeric:tabular-nums}.metric small{font-size:12px;font-weight:400;letter-spacing:0;color:var(--e-muted)}.metric p{font-size:11px;color:var(--e-muted);margin:5px 0 0}
      button,select{font:inherit;color:var(--e-text);min-height:44px;border:1px solid var(--e-line);border-radius:12px;background:var(--e-surface)}button{cursor:pointer;padding:11px 13px;display:inline-flex;align-items:center;justify-content:center;gap:8px;font-size:12px;font-weight:550;overflow-wrap:anywhere}button svg{height:18px;width:18px;flex-shrink:0}button.primary{background:var(--e-accent);background:color-mix(in srgb,var(--e-accent) 14%,var(--ha-card-background,var(--card-background-color,#fff)));color:var(--e-accent);border-color:transparent;font-weight:650}button:disabled,select:disabled{opacity:.45;cursor:default}button:focus-visible,select:focus-visible,summary:focus-visible{outline:2px solid var(--e-accent);outline-offset:3px}
      .actions{display:flex;gap:8px}.actions .primary{flex:1}.actions .icon-only{width:48px;flex-shrink:0;padding:10px}.setting-summary{font-size:11px;color:var(--e-muted);line-height:1.65;margin:17px 0 0;overflow-wrap:anywhere}.panels{margin-top:18px;border-top:1px solid var(--e-line)}details{border-bottom:1px solid var(--e-line)}details:last-child{border-bottom:0}summary{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:16px 0;min-height:48px;cursor:pointer;list-style:none;font-size:12px;font-weight:550}summary::-webkit-details-marker{display:none}.panel-status{display:flex;align-items:center;gap:8px;min-width:0;color:var(--e-muted);font-size:11px;font-weight:400;text-align:right}.panel-status>span{overflow-wrap:anywhere}.panel-status svg{width:15px;height:15px;flex-shrink:0}details[open] .panel-status svg{transform:rotate(90deg)}
      .panel-content{padding:0 0 16px}.settings{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}.settings label{display:flex;flex-direction:column;gap:7px;font-size:11px;color:var(--e-muted);min-width:0}.settings label:first-child{grid-column:1/-1}select{padding:10px;font-size:13px;width:100%;min-width:0}.station-actions,.room-chips{display:flex;flex-wrap:wrap;gap:8px}.station-actions button{flex:1 1 120px}.station-settings{margin-top:18px;padding-top:16px;border-top:1px solid var(--e-line)}.preference-note{margin:12px 0 0}.preference-switch{width:100%;justify-content:space-between;grid-column:1/-1}.preference-switch .switch-value{font-size:11px;color:var(--e-accent)}.room-chips button{flex:0 1 auto;max-width:100%}.room-chips button[aria-pressed=true]{background:var(--e-accent);background:color-mix(in srgb,var(--e-accent) 14%,var(--ha-card-background,var(--card-background-color,#fff)));color:var(--e-accent);border-color:var(--e-accent)}.room-footer{display:flex;align-items:end;gap:8px;margin-top:14px}.room-footer label{display:flex;flex-direction:column;gap:6px;font-size:11px;color:var(--e-muted);width:80px;flex-shrink:0}.room-footer button{flex:1}.helper{font-size:11px;line-height:1.6;color:var(--e-muted);margin:0 0 12px}
      .alert{display:flex;align-items:start;gap:10px;margin:0 0 18px;padding:13px;border-radius:12px;background:color-mix(in srgb,var(--error-color,#b94735) 10%,var(--ha-card-background,var(--card-background-color,#fff)));color:var(--error-color,#b94735);font-size:12px;line-height:1.5;flex-wrap:wrap}.alert>svg{width:18px;height:18px;flex-shrink:0}.alert-copy{flex:1;min-width:130px;overflow-wrap:anywhere}.alert-copy strong{display:block;margin-bottom:3px}.alert button{flex:0 1 auto}.error{font-size:12px;line-height:1.6;color:var(--error-color,#b94735);margin:16px 0 0;overflow-wrap:anywhere}.command-status{font-size:11px;color:var(--e-muted);margin:14px 0 0}.is-offline .robot{opacity:.45}.is-offline .dot{background:var(--e-muted)}[hidden]{display:none!important}
      .map{margin:0 0 18px;padding:12px;border-radius:18px;background:var(--e-surface)}.map-frame{position:relative;margin:0 auto;max-width:100%}.map-frame img{display:block;width:100%;height:100%;filter:drop-shadow(0 2px 6px rgba(0,0,0,.12))}.map-rooms{position:absolute;inset:0}.map-rooms button{position:absolute;transform:translate(-50%,-50%);min-height:30px;padding:4px 10px;border-radius:999px;font-size:11px;font-weight:600;background:color-mix(in srgb,var(--ha-card-background,var(--card-background-color,#fff)) 88%,transparent);backdrop-filter:blur(6px);box-shadow:0 1px 4px rgba(0,0,0,.18);white-space:nowrap;max-width:45%;overflow:hidden;text-overflow:ellipsis}.map-rooms button[aria-pressed=true]{background:var(--e-accent);color:var(--text-primary-color,#fff);border-color:var(--e-accent)}.robot-pin{position:absolute;width:14px;height:14px;margin:-7px 0 0 -7px;border-radius:50%;background:#2684ff;box-shadow:0 0 0 3px #fff;pointer-events:none}.robot-pin::after{content:"";position:absolute;inset:-3px;border-radius:50%;border:2px solid #2684ff;animation:eureka-pulse 1.8s ease-out infinite}@keyframes eureka-pulse{from{transform:scale(1);opacity:.8}to{transform:scale(3);opacity:0}}@media (prefers-reduced-motion:reduce){.robot-pin::after{animation:none}}.map-footer{display:flex;gap:8px;margin-top:12px}.map-footer button{flex:1}.map-note{font-size:11px;color:var(--e-muted);margin:8px 0 0;text-align:center}.has-map .hero .robot{display:none}
      @media(max-width:340px){ha-card{padding:18px}.hero{margin:22px 0}.robot{width:68px;height:68px}.robot svg{width:52px;height:52px}.metrics{padding:14px}.metric+.metric{padding-left:16px}.actions{gap:6px}.actions .icon-only{width:44px}.station-actions button{flex-basis:110px}}
      @media(prefers-reduced-motion:no-preference){button{transition:transform 150ms ease-out}button:active:not(:disabled){transform:scale(.98)}}
      </style><ha-card><header><div><h2></h2><p class="eyebrow">Robot vacuum</p></div><div class="battery-wrap" hidden>${eurekaIcon('battery')}<span class="battery"></span></div></header><div class="hero"><div><p class="state" role="status"></p><p class="substate"><span class="dot"></span><span></span></p></div><div class="robot" aria-hidden="true"><svg viewBox="0 0 80 80" fill="none"><circle cx="40" cy="42" r="29" stroke="currentColor" stroke-width="1.6"/><path d="M19 54h42M36 42h8M40 38v8" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><rect x="30" y="18" width="20" height="13" rx="6.5" stroke="currentColor" stroke-width="1.5"/><circle cx="40" cy="65" r="1.6" fill="currentColor"/></svg></div></div><div class="map" hidden><div class="map-frame"><img alt="Map of the home"><span class="robot-pin" hidden></span><div class="map-rooms"></div></div><div class="map-footer" hidden></div><p class="map-note"></p></div><div class="metrics" hidden></div><div class="alert" role="alert" hidden>${eurekaIcon('alert')}<div class="alert-copy"><strong>Attention needed</strong><span></span></div></div><div class="actions"></div><p class="setting-summary" hidden></p><div class="panels"><details data-panel="rooms" hidden><summary data-focus="panel-rooms">Rooms<span class="panel-status"><span></span>${eurekaIcon('chevron')}</span></summary><div class="panel-content"><p class="helper">Choose rooms, then start the selected clean.</p><div class="room-chips"></div><div class="room-footer"></div></div></details><details data-panel="settings" hidden><summary data-focus="panel-settings">Cleaning settings<span class="panel-status">${eurekaIcon('chevron')}</span></summary><div class="panel-content settings"></div></details><details data-panel="station" hidden><summary data-focus="panel-station">Station<span class="panel-status"><span></span>${eurekaIcon('chevron')}</span></summary><div class="panel-content"><p class="helper"></p><div class="station-actions"></div><div class="station-settings settings" hidden></div><p class="helper preference-note" hidden>Manual auto-empty interval applies when Smart auto-empty is off.</p></div></details></div><p class="command-status" role="status" hidden></p><p class="error" role="alert" hidden></p></ha-card>`;
    root.querySelector('ha-card').lang='en';
    root.querySelector('ha-card').classList.toggle('is-offline',offline);
    root.querySelector('h2').textContent=s?.attributes.friendly_name || 'Eureka';
    const stateLabels={docked:'Docked',cleaning:'Cleaning',paused:'Paused',returning:'Returning to dock',idle:'Idle',error:'Error'};
    root.querySelector('.state').textContent=offline ? 'Offline' : stateLabels[s.state] || this._fmt(s);
    root.querySelector('.substate>span:last-child').textContent=offline ? 'Robot is unavailable' : stationBusy ? `Station · ${stationText}` :
      ({cleaning:'Cleaning in progress',paused:'Cleaning is paused',returning:'Heading back to the station',docked:stationText || 'Ready for your next clean',idle:'Ready for your next clean',error:'Check the alert below'}[s.state] || 'Robot status');
    const battery=entity('battery');
    if (known(battery)) {
      const wrap=root.querySelector('.battery-wrap');wrap.hidden=false;
      wrap.querySelector('.battery').textContent=`${battery.state}%`;wrap.setAttribute('aria-label',`Battery ${battery.state}%`);
    }
    const addButton=(parent,label,handler,{enabled=true,primary=false,icon,action,iconOnly=false}={})=>{
      const b=document.createElement('button');b.type='button';
      if(icon) b.innerHTML=eurekaIcon(icon);
      if(!iconOnly) {const span=document.createElement('span');span.textContent=label;b.append(span);}
      b.setAttribute('aria-label',label);b.title=label;
      b.disabled=offline || this._busy || !enabled;
      b.className=[primary?'primary':'',iconOnly?'icon-only':''].filter(Boolean).join(' ');
      b.dataset.focus=action || label;
      if(action) b.dataset.action=action;
      b.onclick=handler;parent.append(b);return b;
    };
    const metrics=root.querySelector('.metrics');
    for(const [role,label,unit] of [['cleaned_area','Recorded area','m²'],['clean_time','Recorded time','min']]) {
      const e=entity(role);if(!known(e)) continue;
      const metric=document.createElement('div');metric.className='metric';metric.dataset.metric=role;
      const strong=document.createElement('strong');strong.textContent=`${e.state} `;
      const small=document.createElement('small');small.textContent=unit;strong.append(small);
      const p=document.createElement('p');p.textContent=label;metric.append(strong,p);metrics.append(metric);metrics.hidden=false;
    }
    const faults=['robot_fault','station_fault'].map(entity).filter(e=>known(e) && e.state!=='none');
    const shortage=entity('water_shortage')?.state==='on';
    if(!offline && (faults.length || shortage)) {
      const alert=root.querySelector('.alert');alert.hidden=false;
      alert.querySelector('.alert-copy span').textContent=faults.map(e=>this._fmt(e)).join(' · ') || 'Clean water tank empty';
      const check=find('check_water');
      if(shortage && check) addButton(alert,'Check water',()=>this.call('button','press',check),{enabled:s.state==='docked' && h.states[check]?.state!=='unavailable',icon:'water',action:'alert-check-water'});
    }
    const actions=root.querySelector('.actions');
    if(['cleaning','returning'].includes(s?.state) && (features&4)) addButton(actions,'Pause cleaning',()=>this.call('vacuum','pause',this._config.entity),{primary:true,icon:'pause',action:'pause'});
    else if(features&8192) addButton(actions,s?.state==='paused'?'Resume cleaning':'Start cleaning',()=>this.call('vacuum','start',this._config.entity),{primary:true,icon:'play',action:'start'});
    if(features&16) addButton(actions,'Return to dock',()=>this.call('vacuum','return_to_base',this._config.entity),{icon:'dock',iconOnly:true,action:'dock'});
    if(features&8) addButton(actions,'Stop cleaning',()=>this.call('vacuum','stop',this._config.entity),{icon:'stop',iconOnly:true,action:'stop'});
    const settingsPanel=root.querySelector('[data-panel="settings"]'), settings=settingsPanel.querySelector('.settings'), summaries=[];
    const addSelect=(label,options,current,handler,{enabled=true,key,parent=settings,help}={})=>{
      if(parent===settings)settingsPanel.hidden=false;
      const field=document.createElement('label');field.textContent=label;
      const select=document.createElement('select');select.setAttribute('aria-label',label);select.dataset.focus=key;
      select.disabled=offline || this._busy || !enabled;
      if(!options.includes(current)) {const option=document.createElement('option');option.value='';option.textContent='Unknown';option.disabled=true;select.append(option);}
      for(const value of options) {const option=document.createElement('option');option.value=value;option.textContent=EUREKA_OPTIONS[value] || value;select.append(option);}
      select.value=current || '';select.onfocus=()=>{if(!this._restoringFocus)this._picking=true;};select.onpointerdown=()=>this._picking=true;select.onkeydown=event=>this._pickerKey(event);select.onblur=()=>this._pickDone();
      select.onchange=()=>{this._picking=false;handler(select.value);};field.append(select);if(help){const note=document.createElement("span");note.className="helper";note.textContent=help;field.append(note);}parent.append(field);
    };
    for(const [role,label] of [['clean_mode','Cleaning mode'],['water_level','Mopping intensity']]) {
      const id=find(role),e=h.states[id];
      if(e?.attributes.options?.length) {
        addSelect(label,e.attributes.options,e.state,value=>this.call('select','select_option',id,{option:value}),{enabled:known(e),key:role});
        if(known(e)) summaries.push(role==='clean_mode' ? EUREKA_OPTIONS[e.state] || this._fmt(e) : `Water ${EUREKA_OPTIONS[e.state] || e.state}`);
      }
    }
    if((features&32) && s?.attributes.fan_speed_list?.length) {
      addSelect('Suction',s.attributes.fan_speed_list,s.attributes.fan_speed,value=>this.call('vacuum','set_fan_speed',this._config.entity,{fan_speed:value}),{key:'fan'});
      if(s.attributes.fan_speed) summaries.splice(Math.min(1,summaries.length),0,`Suction ${EUREKA_OPTIONS[s.attributes.fan_speed] || s.attributes.fan_speed}`);
    }
    if(summaries.length) {const p=root.querySelector('.setting-summary');p.hidden=false;p.textContent=summaries.join(' · ');}
    const stationPanel=root.querySelector('[data-panel="station"]');
    stationPanel.querySelector('.panel-status>span').textContent=offline?'Unavailable':stationText;
    stationPanel.querySelector('.helper').textContent=s?.state==='docked' ? 'Station controls are available while the robot is docked.' : 'Dock the robot to use station controls.';
    for(const [role,label,icon] of [['wash_mops','Wash mops','wash'],['stop_washing','Stop washing','stop'],['empty_dust','Empty dust','bin'],['dry_mops','Dry mops','dry'],['stop_drying','Stop drying','stop'],['clean_station','Clean tray','wash'],['check_water','Check water','water']]) {
      const id=find(role);if(!id)continue;
      stationPanel.hidden=false;
      // Keep stop actions where they are useful, based only on reported station state.
      if(role==='stop_washing' && station?.state!=='washing') continue;
      if(role==='stop_drying' && !['drying','air_drying'].includes(station?.state)) continue;
      addButton(stationPanel.querySelector('.station-actions'),label,()=>this.call('button','press',id),{enabled:s?.state==='docked' && h.states[id]?.state!=='unavailable',icon,action:role});
    }
    const stationSettings=stationPanel.querySelector('.station-settings');
    for(const [role,label] of [['mop_wash_area','Mop wash frequency'],['auto_empty_frequency','Manual auto-empty interval'],['tray_clean_frequency','Tray cleaning frequency'],['drying_program','Drying program']]) {
      const id=find(role),e=h.states[id];if(!e?.attributes.options?.length || !known(e))continue;
      stationPanel.hidden=false;stationSettings.hidden=false;
      addSelect(label,e.attributes.options,e.state,value=>this.call('select','select_option',id,{option:value}),{key:role,parent:stationSettings,enabled:role!=='tray_clean_frequency' || entity('auto_drying')?.state==='on',help:role==='tray_clean_frequency' && entity('auto_drying')?.state!=='on'?'Enable Automatic drying to change this setting.':undefined});
    }
    for(const [role,label,parent] of [['carpet_boost','Carpet boost',settings],['auto_drying','Automatic drying',stationSettings],['smart_auto_empty','Smart auto-empty',stationSettings]]) {
      const id=find(role),e=h.states[id];if(!e || !['on','off'].includes(e.state))continue;
      if(parent===settings)settingsPanel.hidden=false;else{stationPanel.hidden=false;stationSettings.hidden=false;}
      const b=addButton(parent,label,()=>this.call('switch',e.state==='on'?'turn_off':'turn_on',id),{action:role});
      b.classList.add('preference-switch');b.setAttribute('role','switch');b.setAttribute('aria-checked',String(e.state==='on'));
      const value=document.createElement('span');value.className='switch-value';value.textContent=e.state==='on'?'On':'Off';b.append(value);
    }
    stationPanel.querySelector('.preference-note').hidden=stationSettings.hidden || !find('auto_empty_frequency');
    const mapState=entity('map');
    const mapReady=mapState && mapState.state!=='unavailable' && mapState.attributes.entity_picture && mapState.attributes.width;
    if(mapState && !mapReady) {
      const box=root.querySelector('.map'), m=mapState.attributes;
      box.hidden=false;box.querySelector('.map-frame').hidden=true;
      box.querySelector('.map-note').textContent=m.cloud_error ? `Cloud map: ${m.cloud_error}` : m.cloud_connected ? 'Cloud map connected · waiting for the robot map…' : 'Cloud map: connecting…';
    }
    if(mapReady && mapState.state!=='unavailable' && mapState.attributes.entity_picture && mapState.attributes.width) {
      const m=mapState.attributes, box=root.querySelector('.map'), frame=box.querySelector('.map-frame');
      box.hidden=false;frame.hidden=false;root.querySelector('ha-card').classList.add('has-map');
      const maxH=this._config.map_height || 380;
      frame.style.aspectRatio=`${m.width} / ${m.height}`;frame.style.width=`min(100%, ${Math.round(maxH*m.width/m.height)}px)`;
      const img=frame.querySelector('img'), src=`${m.entity_picture}&v=${encodeURIComponent(mapState.state)}`;
      if(this._mapSrc && this._mapSrc!==src){const cached=new Image();cached.src=src;img.src=this._mapSrc;cached.onload=()=>{this._mapSrc=src;const live=this.shadowRoot.querySelector('.map-frame img');if(live)live.src=src;};}
      else {this._mapSrc=src;img.src=src;}
      const pin=frame.querySelector('.robot-pin');
      if(Array.isArray(m.robot)){pin.hidden=false;pin.style.left=`${m.robot[0]*100}%`;pin.style.top=`${m.robot[1]*100}%`;}
      const names=s?.attributes.rooms || {}, layer=frame.querySelector('.map-rooms');
      for(const [id,[x,y]] of Object.entries(m.rooms || {})) {
        if(!(id in names))continue;
        const b=addButton(layer,names[id],()=>{this._rooms.has(id)?this._rooms.delete(id):this._rooms.add(id);this.render();},{action:`map-room-${id}`,enabled:this._rooms.size<10 || this._rooms.has(id)});
        b.style.left=`${x*100}%`;b.style.top=`${y*100}%`;b.setAttribute('aria-pressed',String(this._rooms.has(id)));
      }
      const footer=box.querySelector('.map-footer');
      if(this._rooms.size){footer.hidden=false;addButton(footer,`Clean ${this._rooms.size} room${this._rooms.size>1?'s':''}`,()=>this.call('eureka_robot','clean_rooms',this._config.entity,{rooms:[...this._rooms].map(Number),repeats:this._repeats}),{primary:true,icon:'play',action:'map-clean'});addButton(footer,'Clear',()=>{this._rooms.clear();this.render();},{action:'map-clear'});}
      box.querySelector('.map-note').textContent=m.cloud_connected===false?'Cloud map offline · showing the last map':'Tap rooms on the map to select them';
    }
    const rooms=s?.attributes.rooms;
    if(rooms && Object.keys(rooms).length) {
      const section=root.querySelector('[data-panel="rooms"]');section.hidden=false;
      for(const id of [...this._rooms]) if(!(id in rooms))this._rooms.delete(id);
      section.querySelector('.panel-status>span').textContent=this._rooms.size?`${this._rooms.size} selected`:'Select rooms';
      for(const [id,name] of Object.entries(rooms)) {
        const b=addButton(section.querySelector('.room-chips'),name,()=>{this._rooms.has(id)?this._rooms.delete(id):this._rooms.add(id);this.render();},{action:`room-${id}`,enabled:this._rooms.size<10 || this._rooms.has(id)});
        b.setAttribute('aria-pressed',String(this._rooms.has(id)));
      }
      const footer=section.querySelector('.room-footer'),label=document.createElement('label');label.textContent='Passes';
      const repeat=document.createElement('select');repeat.setAttribute('aria-label','Cleaning passes');repeat.dataset.focus='repeats';repeat.disabled=offline || this._busy;
      for(const n of [1,2,3]) {const option=document.createElement('option');option.value=n;option.textContent=`${n}×`;repeat.append(option);}
      repeat.value=this._repeats;repeat.onfocus=()=>{if(!this._restoringFocus)this._picking=true;};repeat.onpointerdown=()=>this._picking=true;repeat.onkeydown=event=>this._pickerKey(event);repeat.onblur=()=>this._pickDone();
      repeat.onchange=()=>{this._repeats=Number(repeat.value);this._picking=false;if(this._stale)this.render();};label.append(repeat);footer.append(label);
      addButton(footer,'Clean selected',()=>this.call('eureka_robot','clean_rooms',this._config.entity,{rooms:[...this._rooms].map(Number),repeats:this._repeats}),{enabled:this._rooms.size>0,primary:true,icon:'play',action:'clean-rooms'});
    } else this._rooms.clear();
    for(const panel of root.querySelectorAll('details')) {
      panel.open=!!this._panels[panel.dataset.panel];
      panel.ontoggle=()=>{if(panel.isConnected)this._panels[panel.dataset.panel]=panel.open;};
    }
    root.querySelector('.panels').hidden=[...root.querySelectorAll('details')].every(e=>e.hidden);
    if(this._busy) {const status=root.querySelector('.command-status');status.hidden=false;status.textContent='Sending command…';}
    if(this._error) {const error=root.querySelector('.error');error.hidden=false;error.textContent=this._error;}
    if(focused) {
      const target=[...root.querySelectorAll('[data-focus]')].find(e=>e.dataset.focus===focused);
      if(target && !target.disabled) {
        this._restoringFocus=true;target.focus({preventScroll:true});this._restoringFocus=false;this._pendingFocus=undefined;
      }
    }
  }
  async call(domain,service,entity_id,data={}) {
    if(this._busy) return;
    const commandEntity=this._config.entity;
    this._pendingFocus=this.shadowRoot.activeElement?.dataset.focus;
    this._busy=true;this._error='';this.render();
    try {
      await this._hass.callService(domain,service,{entity_id,...data});
      if(service==='clean_rooms' && this._config.entity===commandEntity)this._rooms.clear();
    } catch(err) {if(this._config.entity===commandEntity)this._error=err.message || String(err);}
    finally {this._busy=false;this.render();}
  }
}
class EurekaRobotCardEditor extends HTMLElement {
  setConfig(config) {this._config={...config};this.render();}
  set hass(hass) {this._hass=hass;this.render();}
  render() {
    if(!this._hass || !this._config)return;
    if(!this._form) {
      this._form=document.createElement('ha-form');this._form.schema=[{name:'entity',selector:{entity:{domain:'vacuum',integration:'eureka_robot'}}}];
      this._form.computeLabel=()=>'Eureka vacuum';
      this._form.addEventListener('value-changed',e=>{this._config={...this._config,...e.detail.value};this.dispatchEvent(new CustomEvent('config-changed',{detail:{config:this._config},bubbles:true,composed:true}));});this.append(this._form);
    }
    this._form.hass=this._hass;this._form.data=this._config;
  }
}
if(!customElements.get('eureka-robot-card'))customElements.define('eureka-robot-card',EurekaRobotCard);
if(!customElements.get('eureka-robot-card-editor'))customElements.define('eureka-robot-card-editor',EurekaRobotCardEditor);
window.customCards=window.customCards || [];
if(!window.customCards.some(c=>c.type==='eureka-robot-card'))window.customCards.push({type:'eureka-robot-card',name:'Eureka Robot',description:'Local Eureka robot controls',preview:true});
