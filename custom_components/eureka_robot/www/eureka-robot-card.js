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

class EurekaRobotFullCard extends HTMLElement {
  constructor() {
    super(); this.attachShadow({mode:'open'});
    this._busy=false; this._rooms=new Set(); this._repeats=1; this._panels={};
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
      ha-card.embedded{background:transparent;box-shadow:none;border:0;padding-top:4px}ha-card.embedded header,ha-card.embedded .hero{display:none}
      .map{margin:0 0 18px;padding:12px;border-radius:18px;background:var(--e-surface)}.map-frame{position:relative;margin:0 auto;max-width:100%}.map-frame img{display:block;width:100%;height:100%;filter:drop-shadow(0 2px 6px rgba(0,0,0,.12))}.map-rooms{position:absolute;inset:0}.map-rooms button{position:absolute;transform:translate(-50%,-50%);min-height:30px;padding:4px 10px;border-radius:999px;font-size:11px;font-weight:600;background:color-mix(in srgb,var(--ha-card-background,var(--card-background-color,#fff)) 88%,transparent);backdrop-filter:blur(6px);box-shadow:0 1px 4px rgba(0,0,0,.18);white-space:nowrap;max-width:45%;overflow:hidden;text-overflow:ellipsis}.map-rooms button[aria-pressed=true]{background:var(--e-accent);color:var(--text-primary-color,#fff);border-color:var(--e-accent)}.robot-pin{position:absolute;width:14px;height:14px;margin:-7px 0 0 -7px;border-radius:50%;background:#2684ff;box-shadow:0 0 0 3px #fff;pointer-events:none}.robot-pin::after{content:"";position:absolute;inset:-3px;border-radius:50%;border:2px solid #2684ff;animation:eureka-pulse 1.8s ease-out infinite}@keyframes eureka-pulse{from{transform:scale(1);opacity:.8}to{transform:scale(3);opacity:0}}@media (prefers-reduced-motion:reduce){.robot-pin::after{animation:none}}.map-footer{display:flex;gap:8px;margin-top:12px}.map-footer button{flex:1}.map-note{font-size:11px;color:var(--e-muted);margin:8px 0 0;text-align:center}.has-map .hero .robot{display:none}
      @media(max-width:340px){ha-card{padding:18px}.hero{margin:22px 0}.robot{width:68px;height:68px}.robot svg{width:52px;height:52px}.metrics{padding:14px}.metric+.metric{padding-left:16px}.actions{gap:6px}.actions .icon-only{width:44px}.station-actions button{flex-basis:110px}}
      @media(prefers-reduced-motion:no-preference){button{transition:transform 150ms ease-out}button:active:not(:disabled){transform:scale(.98)}}
      </style><ha-card><header><div><h2></h2><p class="eyebrow">Robot vacuum</p></div><div class="battery-wrap" hidden>${eurekaIcon('battery')}<span class="battery"></span></div></header><div class="hero"><div><p class="state" role="status"></p><p class="substate"><span class="dot"></span><span></span></p></div><div class="robot" aria-hidden="true"><svg viewBox="0 0 80 80" fill="none"><circle cx="40" cy="42" r="29" stroke="currentColor" stroke-width="1.6"/><path d="M19 54h42M36 42h8M40 38v8" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><rect x="30" y="18" width="20" height="13" rx="6.5" stroke="currentColor" stroke-width="1.5"/><circle cx="40" cy="65" r="1.6" fill="currentColor"/></svg></div></div><div class="map" hidden><div class="map-frame"><img alt="Map of the home"><span class="robot-pin" hidden></span><div class="map-rooms"></div></div><div class="map-footer" hidden></div><p class="map-note"></p></div><div class="metrics" hidden></div><div class="alert" role="alert" hidden>${eurekaIcon('alert')}<div class="alert-copy"><strong>Attention needed</strong><span></span></div></div><div class="actions"></div><p class="setting-summary" hidden></p><div class="panels"><details data-panel="rooms" hidden><summary data-focus="panel-rooms">Rooms<span class="panel-status"><span></span>${eurekaIcon('chevron')}</span></summary><div class="panel-content"><p class="helper">Choose rooms, then start the selected clean.</p><div class="room-chips"></div><div class="room-footer"></div></div></details><details data-panel="settings" hidden><summary data-focus="panel-settings">Cleaning settings<span class="panel-status">${eurekaIcon('chevron')}</span></summary><div class="panel-content settings"></div></details><details data-panel="station" hidden><summary data-focus="panel-station">Station<span class="panel-status"><span></span>${eurekaIcon('chevron')}</span></summary><div class="panel-content"><p class="helper"></p><div class="station-actions"></div><div class="station-settings settings" hidden></div><p class="helper preference-note" hidden>Manual auto-empty interval applies when Smart auto-empty is off.</p></div></details></div><p class="command-status" role="status" hidden></p><p class="error" role="alert" hidden></p></ha-card>`;
    root.querySelector('ha-card').lang='en';
    root.querySelector('ha-card').classList.toggle('embedded',!!this._config.embedded);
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
const EUREKA_MDI = {"flash":"M7,2V13H10V22L17,10H13L17,2H7Z","play":"M8,5.14V19.14L19,12.14L8,5.14Z","pause":"M14,19H18V5H14M6,19H10V5H6V19Z","stop":"M18,18H6V6H18V18Z","dock":"M15 13L11 17V14H2V12H11V9L15 13M5 20V16H7V18H17V10.19L12 5.69L7.21 10H4.22L12 3L22 12H19V20H5Z","robot":"M12,2C14.65,2 17.19,3.06 19.07,4.93L17.65,6.35C16.15,4.85 14.12,4 12,4C9.88,4 7.84,4.84 6.35,6.35L4.93,4.93C6.81,3.06 9.35,2 12,2M3.66,6.5L5.11,7.94C4.39,9.17 4,10.57 4,12A8,8 0 0,0 12,20A8,8 0 0,0 20,12C20,10.57 19.61,9.17 18.88,7.94L20.34,6.5C21.42,8.12 22,10.04 22,12A10,10 0 0,1 12,22A10,10 0 0,1 2,12C2,10.04 2.58,8.12 3.66,6.5M12,6A6,6 0 0,1 18,12C18,13.59 17.37,15.12 16.24,16.24L14.83,14.83C14.08,15.58 13.06,16 12,16C10.94,16 9.92,15.58 9.17,14.83L7.76,16.24C6.63,15.12 6,13.59 6,12A6,6 0 0,1 12,6M12,8A1,1 0 0,0 11,9A1,1 0 0,0 12,10A1,1 0 0,0 13,9A1,1 0 0,0 12,8Z","alert":"M13,13H11V7H13M13,17H11V15H13M12,2A10,10 0 0,0 2,12A10,10 0 0,0 12,22A10,10 0 0,0 22,12A10,10 0 0,0 12,2Z","water":"M12,20A6,6 0 0,1 6,14C6,10 12,3.25 12,3.25C12,3.25 18,10 18,14A6,6 0 0,1 12,20Z","sleep":"M18.73,18C15.4,21.69 9.71,22 6,18.64C2.33,15.31 2.04,9.62 5.37,5.93C6.9,4.25 9,3.2 11.27,3C7.96,6.7 8.27,12.39 12,15.71C13.63,17.19 15.78,18 18,18C18.25,18 18.5,18 18.73,18Z","broom":"M19.36,2.72L20.78,4.14L15.06,9.85C16.13,11.39 16.28,13.24 15.38,14.44L9.06,8.12C10.26,7.22 12.11,7.37 13.65,8.44L19.36,2.72M5.93,17.57C3.92,15.56 2.69,13.16 2.35,10.92L7.23,8.83L14.67,16.27L12.58,21.15C10.34,20.81 7.94,19.58 5.93,17.57Z","route":"M18,15A3,3 0 0,1 21,18A3,3 0 0,1 18,21C16.69,21 15.58,20.17 15.17,19H14V17H15.17C15.58,15.83 16.69,15 18,15M18,17A1,1 0 0,0 17,18A1,1 0 0,0 18,19A1,1 0 0,0 19,18A1,1 0 0,0 18,17M18,8A1.43,1.43 0 0,0 19.43,6.57C19.43,5.78 18.79,5.14 18,5.14C17.21,5.14 16.57,5.78 16.57,6.57A1.43,1.43 0 0,0 18,8M18,2.57A4,4 0 0,1 22,6.57C22,9.56 18,14 18,14C18,14 14,9.56 14,6.57A4,4 0 0,1 18,2.57M8.83,17H10V19H8.83C8.42,20.17 7.31,21 6,21A3,3 0 0,1 3,18C3,16.69 3.83,15.58 5,15.17V14H7V15.17C7.85,15.47 8.53,16.15 8.83,17M6,17A1,1 0 0,0 5,18A1,1 0 0,0 6,19A1,1 0 0,0 7,18A1,1 0 0,0 6,17M6,3A3,3 0 0,1 9,6C9,7.31 8.17,8.42 7,8.83V10H5V8.83C3.83,8.42 3,7.31 3,6A3,3 0 0,1 6,3M6,5A1,1 0 0,0 5,6A1,1 0 0,0 6,7A1,1 0 0,0 7,6A1,1 0 0,0 6,5M11,19V17H13V19H11M7,13H5V11H7V13Z","close":"M19,6.41L17.59,5L12,10.59L6.41,5L5,6.41L10.59,12L5,17.59L6.41,19L12,13.41L17.59,19L19,17.59L13.41,12L19,6.41Z","battery":"M16 20H8V6H16M16.67 4H15V2H9V4H7.33C6.6 4 6 4.6 6 5.33V20.67C6 21.4 6.6 22 7.33 22H16.67C17.41 22 18 21.41 18 20.67V5.33C18 4.6 17.4 4 16.67 4M15 16H9V19H15V16M15 7H9V10H15V7M15 11.5H9V14.5H15V11.5Z","charging":"M16.67,4H15V2H9V4H7.33A1.33,1.33 0 0,0 6,5.33V20.66C6,21.4 6.6,22 7.33,22H16.66C17.4,22 18,21.4 18,20.67V5.33C18,4.6 17.4,4 16.67,4M11,20V14.5H9L13,7V12.5H15","fan":"M4,10A1,1 0 0,1 3,9A1,1 0 0,1 4,8H12A2,2 0 0,0 14,6A2,2 0 0,0 12,4C11.45,4 10.95,4.22 10.59,4.59C10.2,5 9.56,5 9.17,4.59C8.78,4.2 8.78,3.56 9.17,3.17C9.9,2.45 10.9,2 12,2A4,4 0 0,1 16,6A4,4 0 0,1 12,10H4M19,12A1,1 0 0,0 20,11A1,1 0 0,0 19,10C18.72,10 18.47,10.11 18.29,10.29C17.9,10.68 17.27,10.68 16.88,10.29C16.5,9.9 16.5,9.27 16.88,8.88C17.42,8.34 18.17,8 19,8A3,3 0 0,1 22,11A3,3 0 0,1 19,14H5A1,1 0 0,1 4,13A1,1 0 0,1 5,12H19M18,18H4A1,1 0 0,1 3,17A1,1 0 0,1 4,16H18A3,3 0 0,1 21,19A3,3 0 0,1 18,22C17.17,22 16.42,21.66 15.88,21.12C15.5,20.73 15.5,20.1 15.88,19.71C16.27,19.32 16.9,19.32 17.29,19.71C17.47,19.89 17.72,20 18,20A1,1 0 0,0 19,19A1,1 0 0,0 18,18Z","dust":"M20.37,8.91L19.37,10.64L7.24,3.64L8.24,1.91L11.28,3.66L12.64,3.29L16.97,5.79L17.34,7.16L20.37,8.91M6,19V7H11.07L18,11V19A2,2 0 0,1 16,21H8A2,2 0 0,1 6,19Z","timer":"M12,20A7,7 0 0,1 5,13A7,7 0 0,1 12,6A7,7 0 0,1 19,13A7,7 0 0,1 12,20M19.03,7.39L20.45,5.97C20,5.46 19.55,5 19.04,4.56L17.62,6C16.07,4.74 14.12,4 12,4A9,9 0 0,0 3,13A9,9 0 0,0 12,22C17,22 21,17.97 21,13C21,10.88 20.26,8.93 19.03,7.39M11,14H13V8H11M15,1H9V3H15V1Z","check":"M20,12A8,8 0 0,1 12,20A8,8 0 0,1 4,12A8,8 0 0,1 12,4C12.76,4 13.5,4.11 14.2,4.31L15.77,2.74C14.61,2.26 13.34,2 12,2A10,10 0 0,0 2,12A10,10 0 0,0 12,22A10,10 0 0,0 22,12M7.91,10.08L6.5,11.5L11,16L21,6L19.59,4.58L11,13.17L7.91,10.08Z","tune":"M8 13C6.14 13 4.59 14.28 4.14 16H2V18H4.14C4.59 19.72 6.14 21 8 21S11.41 19.72 11.86 18H22V16H11.86C11.41 14.28 9.86 13 8 13M8 19C6.9 19 6 18.1 6 17C6 15.9 6.9 15 8 15S10 15.9 10 17C10 18.1 9.1 19 8 19M19.86 6C19.41 4.28 17.86 3 16 3S12.59 4.28 12.14 6H2V8H12.14C12.59 9.72 14.14 11 16 11S19.41 9.72 19.86 8H22V6H19.86M16 9C14.9 9 14 8.1 14 7C14 5.9 14.9 5 16 5S18 5.9 18 7C18 8.1 17.1 9 16 9Z","pump":"M19,14.5C19,14.5 21,16.67 21,18A2,2 0 0,1 19,20A2,2 0 0,1 17,18C17,16.67 19,14.5 19,14.5M5,18V9A2,2 0 0,1 3,7A2,2 0 0,1 5,5V4A2,2 0 0,1 7,2H9A2,2 0 0,1 11,4V5H19A2,2 0 0,1 21,7V9L21,11A1,1 0 0,1 22,12A1,1 0 0,1 21,13H17A1,1 0 0,1 16,12A1,1 0 0,1 17,11V9H11V18H12A2,2 0 0,1 14,20V22H2V20A2,2 0 0,1 4,18H5Z","home":"M12 5.69L17 10.19V18H15V12H9V18H7V10.19L12 5.69M12 3L2 12H5V20H11V14H13V20H19V12H22","map":"M15,19L9,16.89V5L15,7.11M20.5,3C20.44,3 20.39,3 20.34,3L15,5.1L9,3L3.36,4.9C3.15,4.97 3,5.15 3,5.38V20.5A0.5,0.5 0 0,0 3.5,21C3.55,21 3.61,21 3.66,20.97L9,18.9L15,21L20.64,19.1C20.85,19 21,18.85 21,18.62V3.5A0.5,0.5 0 0,0 20.5,3Z","area":"M3 3h18v18H3V3zm2 2v14h14V5H5z"};
/* ---------- Compact dashboard card + popup ---------- */
// Icons: Material Design Icons (Pictogrammers), Apache-2.0.
const eurekaMdi = (name, cls='') => `<svg class="mdi ${cls}" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="${EUREKA_MDI[name] || EUREKA_MDI.robot}"/></svg>`;
const EUREKA_PHOTO_BY_STATION = {washing:'self_cleaning', cleaning_mops:'self_cleaning', mop_washing:'self_cleaning', emptying:'collecting_dust', collecting_dust:'collecting_dust', dust_collecting:'collecting_dust'};

class EurekaRobotCard extends HTMLElement {
  constructor() {
    super(); this.attachShadow({mode:'open'});
    this._busy=false; this._error=''; this._imgFailed=false;
  }
  static getConfigElement() { return document.createElement('eureka-robot-card-editor'); }
  static getStubConfig(hass) {
    return {entity:Object.values(hass?.entities || {}).find(e=>e.entity_id.startsWith('vacuum.') && e.platform==='eureka_robot')?.entity_id || ''};
  }
  setConfig(config) {
    if (config.entity && !config.entity.startsWith('vacuum.')) throw new Error('Select a vacuum entity');
    if (this._config?.entity!==config.entity) {this._error=''; this._imgFailed=false; this._closeDialog();}
    this._config={...config};
    if (config.mode==='full') { this._mountFull(); return; }
    this.shadowRoot.querySelector('eureka-robot-full-card')?.remove();
    this._sig=undefined; this.render();
  }
  _mountFull() {
    let full=this.shadowRoot.querySelector('eureka-robot-full-card');
    if(!full) {this.shadowRoot.replaceChildren();full=document.createElement('eureka-robot-full-card');this.shadowRoot.append(full);}
    full.setConfig({entity:this._config.entity});if(this._hass)full.hass=this._hass;
  }
  _related() {
    const h=this._hass, device=h?.entities?.[this._config?.entity]?.device_id;
    return Object.values(h?.entities || {}).filter(e=>device && e.device_id===device && e.platform==='eureka_robot');
  }
  _signature() {
    const h=this._hass, id=this._config?.entity;
    if (!h || !id) return '';
    const ids=[...new Set([id,...this._related().map(e=>e.entity_id)])];
    return JSON.stringify([ids.map(e=>[e,h.states[e]]),this._busy,this._error,this._imgFailed,this._config?.image]);
  }
  set hass(hass) {
    this._hass=hass;
    if (this._config?.mode==='full') { const f=this.shadowRoot.querySelector('eureka-robot-full-card'); if(f)f.hass=hass; return; }
    if (this._dialogCard) this._dialogCard.hass=hass;
    const sig=this._signature();
    if (sig===this._sig) return;
    this.render();
  }
  getCardSize() { return 6; }
  getGridOptions() { return {columns:12, rows:'auto', min_columns:6, min_rows:4}; }
  _fmt(state) {
    if(['robot_fault','station_fault'].includes(state?.attributes?.eureka_role) && EUREKA_FAULTS[state.state])return EUREKA_FAULTS[state.state];
    const text=String(state?.state ?? 'Unknown').replaceAll('_',' ');
    return text.charAt(0).toUpperCase()+text.slice(1);
  }
  render() { try { this._render(); } catch (err) { console.error('eureka-robot-card',err); this._sig=undefined; } }
  _render() {
    if (!this._hass || !this._config) return;
    const h=this._hass, root=this.shadowRoot;
    this._sig=this._signature();
    if (!this._config.entity) { root.innerHTML='<ha-card style="display:block;padding:24px">Select a Eureka vacuum in the card editor.</ha-card>'; return; }
    const s=h.states[this._config.entity], related=this._related();
    const offline=!s || ['unavailable','unknown'].includes(s.state);
    const features=s?.attributes.supported_features || 0;
    const find=role=>related.find(e=>h.states[e.entity_id]?.attributes.eureka_role===role)?.entity_id;
    const entity=role=>h.states[find(role)];
    const known=e=>e && !['unknown','unavailable'].includes(e.state);
    const station=entity('station_status'), battery=entity('battery');
    const level=known(battery) ? Number(battery.state) : NaN;
    const faults=['robot_fault','station_fault'].map(entity).filter(e=>known(e) && e.state!=='none');
    const shortage=entity('water_shortage')?.state==='on';
    const hasAlert=!offline && (faults.length>0 || shortage);
    // One visual state drives colour, icon and copy.
    const stationKey=known(station) ? station.state : '';
    let view;
    if (offline) view={key:'offline',label:'Offline',sub:'Robot is unavailable',icon:'robot'};
    else if (hasAlert || s.state==='error') view={key:'error',label:'Needs attention',sub:faults.map(e=>this._fmt(e)).join(' · ') || (shortage ? 'Clean water tank empty' : 'Check the robot'),icon:'alert'};
    else if (s.state==='cleaning') view={key:'cleaning',label:'Cleaning',sub:'Cleaning in progress',icon:'play'};
    else if (s.state==='paused') view={key:'paused',label:'Paused',sub:'Cleaning is paused',icon:'pause'};
    else if (s.state==='returning') view={key:'returning',label:'Returning',sub:'Heading back to the station',icon:'dock'};
    else if (s.state==='docked') {
      const busy=stationKey && !['idle','charging','charged','sleeping','waiting_to_charge'].includes(stationKey);
      if (busy) view={key:'station',label:'Docked',sub:`Station · ${EUREKA_STATION_STATES[stationKey] || this._fmt(station)}`,icon:'pump'};
      else if (stationKey==='sleeping') view={key:'sleep',label:'Sleeping',sub:'On the station',icon:'sleep'};
      else if (level>=100 || stationKey==='charged') view={key:'docked',label:'Fully charged',sub:'Ready for your next clean',icon:'check'};
      else view={key:'charging',label:'Charging',sub:'On the station',icon:'flash'};
    } else view={key:'idle',label:this._fmt(s),sub:'Ready for your next clean',icon:'robot'};

    const pics=s?.attributes.picture_states || {};
    const stateImg=pics[EUREKA_PHOTO_BY_STATION[stationKey]] || (view.key==='error' && pics.error);
    const photo=this._config.image || stateImg || s?.attributes.picture || '';
    const name=this._config.name || s?.attributes.friendly_name || 'Eureka';
    const mapAvailable=!!entity('map');
    root.innerHTML=`<style>
      :host{display:block}
      ha-card{display:block;container-type:inline-size;--e-accent:var(--primary-color,#326d50);--e-muted:var(--secondary-text-color,#737e76);--e-line:var(--divider-color,#e5eae3);--e-bg:var(--ha-card-background,var(--card-background-color,#fff));--e-ok:var(--success-color,#2fb36d);--e-info:var(--info-color,#2f7df6);--e-warn:var(--warning-color,#f0a02a);--e-bad:var(--error-color,#d9473b);
        --e-state:var(--e-muted);position:relative;overflow:hidden;padding:20px;border-radius:var(--ha-card-border-radius,28px);color:var(--primary-text-color,#222);font-family:var(--ha-font-family-body,var(--paper-font-body1_-_font-family,inherit));
        background:radial-gradient(120% 70% at 50% 18%,color-mix(in srgb,var(--e-state) 16%,transparent),transparent 70%),var(--e-bg);transition:background .4s}
      ha-card[data-view=charging],ha-card[data-view=docked],ha-card[data-view=station],ha-card[data-view=sleep]{--e-state:var(--e-ok)}
      ha-card[data-view=cleaning]{--e-state:var(--e-info)}ha-card[data-view=paused],ha-card[data-view=returning]{--e-state:var(--e-warn)}ha-card[data-view=error]{--e-state:var(--e-bad)}
      .top{display:flex;align-items:flex-start;justify-content:space-between;gap:12px}.top>div{min-width:0}
      .name{margin:0;font-size:12px;font-weight:600;letter-spacing:.4px;text-transform:uppercase;color:var(--e-muted);overflow-wrap:anywhere}
      .status{display:flex;align-items:center;gap:10px;margin:6px 0 0}.status h2{margin:0;font-size:clamp(24px,7vw,30px);font-weight:650;letter-spacing:-.8px;line-height:1.1;overflow-wrap:break-word;hyphens:auto}
      .sub{margin:6px 0 0;font-size:12.5px;line-height:1.45;color:var(--e-muted);overflow-wrap:anywhere}
      .batt{display:flex;align-items:center;gap:5px;flex-shrink:0;padding:7px 11px;border-radius:999px;font-size:13px;font-weight:600;font-variant-numeric:tabular-nums;background:color-mix(in srgb,var(--e-state) 14%,transparent);color:var(--e-state)}
      .batt .mdi{width:19px;height:19px}
      .stage{position:relative;display:grid;place-items:center;margin:2px auto 0;width:min(86%,300px);aspect-ratio:1.18}
      .stage::before{content:"";position:absolute;inset:14% 8% 4%;border-radius:50%;background:radial-gradient(closest-side,color-mix(in srgb,var(--e-state) 30%,transparent),transparent);filter:blur(10px)}
      button.photo{all:unset;position:relative;display:grid;place-items:center;width:100%;height:100%;cursor:pointer;border-radius:24px;overflow:hidden;-webkit-tap-highlight-color:transparent}
      button.photo:focus-visible{outline:2px solid var(--e-accent);outline-offset:4px}
      button.photo img{position:absolute;left:-25%;top:-22%;width:150%;height:150%;max-width:none;object-fit:contain;filter:drop-shadow(0 14px 18px rgba(0,0,0,.22));transition:transform .25s}
      button.photo:active img{transform:scale(.97)}
      .fallback{position:relative;width:62%;aspect-ratio:1;border-radius:50%;display:grid;place-items:center;background:color-mix(in srgb,var(--e-state) 14%,var(--e-bg));color:var(--e-state)}.fallback .mdi{width:58%;height:58%}
      .badge{position:absolute;right:2%;bottom:6%;width:46px;height:46px;border-radius:50%;display:grid;place-items:center;background:var(--e-state);color:#fff;box-shadow:0 6px 16px color-mix(in srgb,var(--e-state) 45%,transparent);pointer-events:none}.badge .mdi{width:25px;height:25px}
      ha-card[data-view=cleaning] .badge::after,ha-card[data-view=error] .badge::after{content:"";position:absolute;inset:0;border-radius:50%;border:2px solid var(--e-state);animation:eureka-ring 1.9s ease-out infinite}
      @keyframes eureka-ring{from{transform:scale(1);opacity:.85}to{transform:scale(1.9);opacity:0}}
      ha-card[data-view=cleaning] .photo img{animation:eureka-float 3.2s ease-in-out infinite}@keyframes eureka-float{50%{transform:translateY(-4px)}}
      @media (prefers-reduced-motion:reduce){ha-card .badge::after,ha-card .photo img{animation:none!important}}
      .hint{display:flex;justify-content:center;margin:0 0 14px}.hint span{display:inline-flex;align-items:center;gap:6px;font-size:11.5px;color:var(--e-muted)}.hint .mdi{width:15px;height:15px}
      .stats{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin:0 0 14px}.stat:nth-child(3){grid-column:1/-1}
      .stat{display:flex;align-items:center;gap:10px;min-width:0;padding:11px 12px;border-radius:16px;background:color-mix(in srgb,var(--e-muted) 9%,transparent)}
      .stat>div{min-width:0}.stat .mdi{width:20px;height:20px;flex-shrink:0;color:var(--e-state)}.stat strong{display:block;font-size:16px;line-height:1.15;font-variant-numeric:tabular-nums;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.stat small{display:block;font-size:10.5px;color:var(--e-muted);margin-top:2px}
      .alert{display:flex;align-items:center;gap:10px;margin:0 0 14px;padding:11px 13px;border-radius:14px;background:color-mix(in srgb,var(--e-bad) 12%,transparent);color:var(--e-bad);font-size:12.5px;line-height:1.4}.alert .mdi{width:20px;height:20px;flex-shrink:0}.alert span{flex:1;min-width:0;overflow-wrap:anywhere}
      .actions{display:flex;flex-wrap:wrap;gap:8px}
      button.act{all:unset;box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:48px;min-width:48px;padding:0 14px;border-radius:16px;cursor:pointer;font-size:14px;font-weight:600;background:color-mix(in srgb,var(--e-muted) 12%,transparent);color:var(--primary-text-color,#222);-webkit-tap-highlight-color:transparent;transition:transform .12s,filter .15s}
      button.act:hover{filter:brightness(.96)}button.act:active{transform:scale(.96)}button.act:focus-visible{outline:2px solid var(--e-accent);outline-offset:2px}
      button.act.primary{flex:1;background:var(--e-state);color:#fff}button.act:disabled{opacity:.45;cursor:default;pointer-events:none}
      button.act .mdi{width:22px;height:22px}
      .error{margin:12px 0 0;font-size:12px;color:var(--e-bad);overflow-wrap:anywhere}
      ha-card.offline .stage{opacity:.5;filter:grayscale(1)}
      @container (max-width:300px){.stats{grid-template-columns:1fr}.stat:nth-child(3){grid-column:auto}button.act.primary{flex:1 1 100%}.actions button.act:not(.primary){flex:1}.stat strong{white-space:normal}}
      [hidden]{display:none!important}
    </style><ha-card data-view="${view.key}" class="${offline?'offline':''}" lang="en">
      <div class="top"><div><p class="name"></p><div class="status"><h2></h2></div><p class="sub" role="status"></p></div><div class="batt" hidden></div></div>
      <div class="stage"><button class="photo" type="button" aria-label="Open map and options" data-focus="open"></button><span class="badge" aria-hidden="true">${eurekaMdi(view.icon)}</span></div>
      <p class="hint"><span>${eurekaMdi(mapAvailable?'map':'tune')}${mapAvailable?'Tap the robot for the map and options':'Tap the robot for options'}</span></p>
      <div class="stats" hidden></div><div class="alert" role="alert" hidden>${eurekaMdi('alert')}<span></span></div>
      <div class="actions"></div><p class="error" role="alert" hidden></p></ha-card>`;
    root.querySelector('.name').textContent=name;
    root.querySelector('h2').textContent=view.label;
    root.querySelector('.sub').textContent=view.sub;
    if (Number.isFinite(level)) {
      const b=root.querySelector('.batt');b.hidden=false;
      b.innerHTML=`${eurekaMdi(view.key==='charging'||view.key==='docked'||view.key==='station'?'charging':'battery')}<span>${level}%</span>`;b.setAttribute('aria-label',`Battery ${level}%`);
    }
    const photoBtn=root.querySelector('button.photo');
    if (photo && !this._imgFailed) {
      const img=document.createElement('img');img.alt=name;img.decoding='async';img.referrerPolicy='no-referrer';img.src=photo;
      img.onerror=()=>{this._imgFailed=true;this.render();};photoBtn.append(img);
    } else photoBtn.innerHTML=`<span class="fallback">${eurekaMdi('robot')}</span>`;
    photoBtn.onclick=()=>this._openDialog();
    const stats=root.querySelector('.stats');
    const addStat=(icon,value,unit,label)=>{
      const d=document.createElement('div');d.className='stat';d.dataset.metric=label;
      d.innerHTML=`${eurekaMdi(icon)}<div><strong></strong><small></small></div>`;
      d.querySelector('strong').textContent=unit?`${value} ${unit}`:value;d.querySelector('small').textContent=label;stats.append(d);stats.hidden=false;
    };
    const area=entity('cleaned_area'), time=entity('clean_time'), mode=entity('clean_mode');
    if(known(area))addStat('route',area.state,'m²','Recorded area');
    if(known(time))addStat('timer',time.state,'min','Recorded time');
    if(known(mode))addStat('broom',EUREKA_OPTIONS[mode.state] || this._fmt(mode),'','Mode');
    if (hasAlert) {
      const a=root.querySelector('.alert');a.hidden=false;a.querySelector('span').textContent=view.sub;
    }
    const actions=root.querySelector('.actions');
    const add=(label,icon,handler,{primary=false,enabled=true,action}={})=>{
      const b=document.createElement('button');b.type='button';b.className='act'+(primary?' primary':'');
      b.innerHTML=eurekaMdi(icon)+(primary?'<span></span>':'');if(primary)b.querySelector('span').textContent=label;
      b.setAttribute('aria-label',label);b.title=label;b.dataset.action=action;b.dataset.focus=action;
      b.disabled=offline || this._busy || !enabled;b.onclick=handler;actions.append(b);return b;
    };
    const entityId=this._config.entity;
    if(['cleaning','returning'].includes(s?.state) && (features&4)) add('Pause','pause',()=>this.call('vacuum','pause',entityId),{primary:true,action:'pause'});
    else if(features&8192) add(s?.state==='paused'?'Resume':'Start cleaning','play',()=>this.call('vacuum','start',entityId),{primary:true,action:'start'});
    if(features&16) add('Return to dock','dock',()=>this.call('vacuum','return_to_base',entityId),{action:'dock'});
    if(features&8) add('Stop','stop',()=>this.call('vacuum','stop',entityId),{action:'stop'});
    add('Map and options','tune',()=>this._openDialog(),{action:'options'});
    const err=root.querySelector('.error');if(this._error){err.hidden=false;err.textContent=this._error;}
    if (this._pendingFocus) {root.querySelector(`[data-focus="${this._pendingFocus}"]`)?.focus();this._pendingFocus=undefined;}
  }
  async call(domain,service,entity_id,data={}) {
    if(this._busy) return;
    const commandEntity=this._config.entity;
    this._pendingFocus=this.shadowRoot.activeElement?.dataset.focus;
    this._busy=true;this._error='';this.render();
    try { await this._hass.callService(domain,service,{entity_id,...data}); }
    catch(err) { if(this._config.entity===commandEntity)this._error=err.message || String(err); }
    finally { this._busy=false;this.render(); }
  }
  /* ----- popup: the full card with map and options ----- */
  _openDialog() {
    if (this._dialog || !this._config?.entity) return;
    const overlay=document.createElement('div');
    overlay.className='eureka-dialog';overlay.setAttribute('role','dialog');overlay.setAttribute('aria-modal','true');overlay.setAttribute('aria-label','Robot map and options');
    overlay.innerHTML=`<style>
      .eureka-dialog{position:fixed;inset:0;z-index:1000;display:flex;align-items:flex-end;justify-content:center;background:rgba(10,14,12,.55);backdrop-filter:blur(6px);animation:ed-fade .2s}
      .eureka-dialog .sheet{position:relative;width:min(560px,100%);max-height:min(94vh,900px);overflow:auto;overscroll-behavior:contain;border-radius:28px 28px 0 0;background:var(--ha-card-background,var(--card-background-color,#fff));box-shadow:0 -10px 40px rgba(0,0,0,.3);animation:ed-rise .28s cubic-bezier(.2,.8,.2,1)}
      @media (min-width:640px){.eureka-dialog{align-items:center}.eureka-dialog .sheet{border-radius:28px}}
      .eureka-dialog .bar{position:sticky;top:0;z-index:2;display:flex;align-items:center;justify-content:space-between;gap:8px;padding:14px 14px 10px 22px;background:var(--ha-card-background,var(--card-background-color,#fff))}
      .eureka-dialog .bar h2{margin:0;font:600 16px/1.2 var(--ha-font-family-body,inherit);color:var(--primary-text-color,#222);overflow-wrap:anywhere}
      .eureka-dialog .close{all:unset;box-sizing:border-box;width:44px;height:44px;border-radius:50%;display:grid;place-items:center;cursor:pointer;color:var(--primary-text-color,#222)}
      .eureka-dialog .close:hover{background:color-mix(in srgb,var(--secondary-text-color,#777) 15%,transparent)}.eureka-dialog .close:focus-visible{outline:2px solid var(--primary-color,#326d50)}
      .eureka-dialog .close svg{width:24px;height:24px}
      @keyframes ed-fade{from{opacity:0}}@keyframes ed-rise{from{transform:translateY(28px);opacity:0}}
      @media (prefers-reduced-motion:reduce){.eureka-dialog,.eureka-dialog .sheet{animation:none}}
    </style><div class="sheet"><div class="bar"><h2></h2><button class="close" type="button" aria-label="Close">${eurekaMdi('close')}</button></div><div class="body"></div></div>`;
    overlay.querySelector('h2').textContent=this._hass?.states[this._config.entity]?.attributes.friendly_name || 'Eureka';
    const card=document.createElement('eureka-robot-full-card');
    card.setConfig({entity:this._config.entity,embedded:true});card.hass=this._hass;
    overlay.querySelector('.body').append(card);
    const close=()=>this._closeDialog();
    overlay.querySelector('.close').onclick=close;
    overlay.addEventListener('pointerdown',e=>{if(e.target===overlay)close();});
    this._onKey=e=>{if(e.key==='Escape'){e.stopPropagation();close();}};
    document.addEventListener('keydown',this._onKey,true);
    this._prevOverflow=document.body.style.overflow;document.body.style.overflow='hidden';
    this._returnFocusKey=this.shadowRoot.activeElement?.dataset.focus || 'open';
    document.body.append(overlay);this._dialog=overlay;this._dialogCard=card;
    overlay.querySelector('.close').focus();
  }
  _closeDialog() {
    if (!this._dialog) return;
    this._dialog.remove();this._dialog=this._dialogCard=null;
    document.removeEventListener('keydown',this._onKey,true);
    document.body.style.overflow=this._prevOverflow ?? '';
    // The card re-renders while the popup is open, so find the control again by its key.
    (this.shadowRoot.querySelector(`[data-focus="${this._returnFocusKey}"]`) || this.shadowRoot.querySelector('button.photo'))?.focus?.();
  }
  disconnectedCallback() { this._closeDialog(); }
}
class EurekaRobotCardEditor extends HTMLElement {
  setConfig(config) {this._config={...config};this.render();}
  set hass(hass) {this._hass=hass;this.render();}
  render() {
    if(!this._hass || !this._config)return;
    if(!this._form) {
      this._form=document.createElement('ha-form');this._form.schema=[{name:'entity',selector:{entity:{domain:'vacuum',integration:'eureka_robot'}}},{name:'mode',selector:{select:{mode:'dropdown',options:[{value:'compact',label:'Compact card (tap the robot for map and options)'},{value:'full',label:'Full card'}]}}},{name:'name',selector:{text:{}}},{name:'image',selector:{text:{}}}];
      this._form.computeLabel=s=>({entity:'Eureka vacuum',mode:'Layout',name:'Name (optional)',image:'Robot photo URL (optional)'}[s.name]||s.name);
      this._form.addEventListener('value-changed',e=>{this._config={...this._config,...e.detail.value};this.dispatchEvent(new CustomEvent('config-changed',{detail:{config:this._config},bubbles:true,composed:true}));});this.append(this._form);
    }
    this._form.hass=this._hass;this._form.data=this._config;
  }
}
if(!customElements.get('eureka-robot-full-card'))customElements.define('eureka-robot-full-card',EurekaRobotFullCard);
if(!customElements.get('eureka-robot-card'))customElements.define('eureka-robot-card',EurekaRobotCard);
if(!customElements.get('eureka-robot-card-editor'))customElements.define('eureka-robot-card-editor',EurekaRobotCardEditor);
window.customCards=window.customCards || [];
if(!window.customCards.some(c=>c.type==='eureka-robot-card'))window.customCards.push({type:'eureka-robot-card',name:'Eureka Robot',description:'Eureka robot: quick controls on the dashboard, map and options in a popup',preview:true});
