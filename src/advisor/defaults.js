// What the Advisor knows on the first day: equipment types, starter rules and control platforms.
// All of it is copied into the Library (Library > Advisor), where the engineer edits it. The rules are common
// practice, not a standard, and stay marked "not reviewed" until the engineer accepts them.
//
// Module limits were read on 26 Dec 2026 from the sources named on each controller. A limit that could not be
// confirmed there is null and shown as "not checked".

const V = 1; // raise it when a starter record changes: untouched copies in the Library are then replaced
const S = (name, suffix, signal, low = null, high = null, unit = '', wiring = '') => ({ name, suffix, signal, low, high, unit, wiring });
const FAULT = S('Fault', 'FLT', 'DI'), RUN = S('Running', 'RUN', 'DI'), AUTO = S('Auto selected', 'AUT', 'DI'), CMD = S('Run command', 'CMD', 'DO');
const VFD = [RUN, FAULT, AUTO, CMD, S('Speed feedback', 'SPD', 'AI', 0, 100, '%', '4-wire'), S('Speed reference', 'REF', 'AO', 0, 100, '%')];
const DOL = [RUN, S('Trip', 'TRP', 'DI'), AUTO, CMD];
const pv = (unit, wiring) => [S('Measured value', '', 'AI', null, null, unit, wiring)];

const T = (id, name, category, prefix, start, signals, extra = {}) => ({ id: `eq_${id}`, kind: 'type', name, category, prefix, start, signals, speed: '', phases: 3, spec: '', why: '', measure: '', enabled: true, builtin: V, edited: false, status: 'starter', ...extra });
const inst = (id, name, prefix, spec, why, measure, signals) => T(id, name, 'instrument', prefix, 101, signals, { spec, why, measure });

export const TYPES = [
  T('blower_vfd', 'Blower, variable speed', 'motor', '-M', 1, VFD, { speed: 'variable' }),
  T('blower', 'Blower, fixed speed', 'motor', '-M', 1, DOL, { speed: 'fixed' }),
  T('pump_vfd', 'Pump, variable speed', 'motor', '-M', 1, VFD, { speed: 'variable' }),
  T('pump', 'Pump, fixed speed', 'motor', '-M', 1, DOL, { speed: 'fixed' }),
  T('mixer', 'Mixer, fixed speed', 'motor', '-M', 1, DOL, { speed: 'fixed' }),
  T('motor_vfd', 'Other motor, variable speed', 'motor', '-M', 1, VFD, { speed: 'variable' }),
  T('motor', 'Other motor, fixed speed', 'motor', '-M', 1, DOL, { speed: 'fixed' }),
  T('dosing', 'Dosing pump, single-phase', 'motor', '-M', 1, [RUN, FAULT, CMD, S('Dosing rate', 'REF', 'AO', 0, 100, '%')], { speed: 'fixed', phases: 1 }),
  T('valve', 'Motorised valve, open/close', 'valve', '-Y', 1, [S('Open', 'ZSO', 'DI'), S('Closed', 'ZSC', 'DI'), S('Open command', 'OPN', 'DO'), S('Close command', 'CLS', 'DO')], { spec: 'Motorised valve, open/close, with end-position switches', why: 'Opens and closes on command and reports both end positions' }),
  T('valve_control', 'Control valve, 4-20 mA', 'valve', '-Y', 1, [S('Position feedback', 'POS', 'AI', 0, 100, '%', '4-wire'), S('Position reference', 'REF', 'AO', 0, 100, '%')], { spec: 'Control valve with 4-20 mA positioner and position feedback', why: 'Flow must be set between open and closed' }),
  inst('do', 'Dissolved oxygen analyser', 'AIT-', 'Dissolved oxygen analyser, 4-20 mA output', 'Measures oxygen in the basin, for aeration control', 'oxygen', pv('mg/l', '4-wire')),
  inst('ph', 'pH analyser', 'AIT-', 'pH analyser, 4-20 mA output', 'Measures pH, for dosing or discharge monitoring', 'pH', pv('pH', '4-wire')),
  inst('tss', 'Turbidity or solids analyser', 'AIT-', 'Turbidity or suspended solids analyser, 4-20 mA output', 'Measures solids, for sludge or discharge monitoring', 'turbidity', pv('', '4-wire')),
  inst('level', 'Level transmitter', 'LIT-', 'Level transmitter, 4-20 mA, 2-wire', 'Gives a continuous level, for pump control and dry-run protection', 'level', pv('m', '2-wire')),
  inst('level_switch', 'Level switch', 'LS-', 'Level switch, volt-free contact', 'Gives a level alarm that does not depend on the transmitter', 'level switch', [S('Level reached', '', 'DI')]),
  inst('flow', 'Flow meter', 'FIT-', 'Flow meter, 4-20 mA output', 'Measures flow', 'flow', pv('m³/h', '4-wire')),
  inst('pressure', 'Pressure transmitter', 'PIT-', 'Pressure transmitter, 4-20 mA, 2-wire', 'Measures pressure', 'pressure', pv('bar', '2-wire')),
  inst('temperature', 'Temperature transmitter', 'TIT-', 'Temperature transmitter, 4-20 mA, 2-wire', 'Measures temperature', 'temperature', pv('°C', '2-wire')),
  T('panel', 'Control panel', 'panel', '+CP', 1, [S('Emergency stop status', 'ESTOP', 'DI'), S('Phase healthy', 'PHASE', 'DI')]),
];

const W = (field, op, value = '') => ({ field, op, value });
const G = (fn, category, spec, match = [], extra = {}) => ({ fn, category, spec, match, qty: 1, per: 'each', ...extra });
const R = (order, id, name, role, when, suggest, why, extra = {}) => ({ id: `ru_${id}`, kind: 'rule', order, name, role, when, suggest, why, starter: '', advice: '', source: 'BES starter rule: common practice', status: 'starter', enabled: true, builtin: V, edited: false, ...extra });
const MOTOR3 = [W('category', '=', 'motor'), W('phases', '=', 3)];
const PANEL = [W('category', '=', 'panel')];

export const RULES = [
  R(10, 'vfd', 'Variable-speed motor gets a drive', 'Starter', [...MOTOR3, W('speed', '=', 'variable')],
    [G('Drive', 'vfd', 'VFD for {kW} kW motor, {voltage} V 3-phase', [W('kW', '>=', '{kW}'), W('description', 'has not', 'soft')])],
    'The speed must change while it runs, which a DOL or star-delta starter cannot do', { starter: 'VFD', advice: 'Check each drive\'s output current against the motor nameplate current, not only the kW.' }),
  R(20, 'dol', 'Small fixed-speed motor starts DOL', 'Starter', [...MOTOR3, W('speed', '=', 'fixed'), W('kW', '<=', 7.5)],
    [G('Motor protection breaker', 'mpcb', 'Motor protection breaker for {kW} kW motor, {voltage} V; setting range must include the nameplate current', [W('setting', 'range includes', '{ratedA}')]),
      G('Contactor', 'contactor', 'Contactor, AC-3 rating {kW} kW or more at 400 V, 24 V DC coil', [W('ac3kW', '>=', '{kW}'), W('coil', 'has', '24 V')])],
    'Fixed speed and 7.5 kW or less: direct-on-line is the simplest starter', { starter: 'DOL' }),
  R(30, 'star_delta', 'Medium fixed-speed motor starts star-delta', 'Starter', [...MOTOR3, W('speed', '=', 'fixed'), W('kW', '>', 7.5), W('kW', '<=', 30)],
    [G('Star-delta starter', 'misc', 'Star-delta starter for {kW} kW motor, {voltage} V, 24 V DC coils, with motor protection')],
    'Above 7.5 kW a direct start can pull the supply voltage down; star-delta lowers the starting current', { starter: 'SD', advice: 'Star-delta needs a motor with six terminals, wound for the supply voltage in delta.' }),
  R(40, 'soft', 'Large fixed-speed motor gets a soft starter', 'Starter', [...MOTOR3, W('speed', '=', 'fixed'), W('kW', '>', 30)],
    [G('Soft starter', 'vfd', 'Soft starter for {kW} kW motor, {voltage} V 3-phase', [W('kW', '>=', '{kW}'), W('description', 'has', 'soft')])],
    'Above 30 kW a soft starter limits the starting current and the mechanical shock', { starter: 'SS' }),
  R(50, 'single_phase', 'Single-phase motor', 'Starter', [W('category', '=', 'motor'), W('phases', '=', 1)],
    [G('Motor circuit', 'misc', 'Breaker and contactor for {kW} kW single-phase motor, 24 V DC coil')], 'A single-phase motor needs its own protected and switched circuit', { starter: 'DOL' }),
  R(60, 'instrument', 'Field instrument from its type', 'Instrument', [W('category', '=', 'instrument')],
    [G('{type}', 'instrument', '{spec}', [W('measure', 'has', '{measure}')])], '{typeWhy}'),
  R(70, 'valve', 'Valve from its type', 'Valve', [W('category', '=', 'valve')], [G('{type}', 'misc', '{spec}')], '{typeWhy}'),
  R(80, 'ex_ai', 'Barrier for analogue signals from a hazardous area', 'Barrier AI', [W('category', '=', 'instrument'), W('ex', '=', 'yes'), W('AI', '>', 0)],
    [G('Barrier, 4-20 mA', 'interface', 'Isolating Ex i barrier, 4-20 mA input, 24 V DC, certified for the zone', [W('ex', 'filled'), W('input', 'has', '4-20')], { per: 'AI' })],
    'The signal comes from a hazardous area, so its energy must be limited', { advice: 'Hazardous area: confirm the zone, gas group and temperature class, and check every Ex i loop calculation. BES does not do this.' }),
  R(90, 'ex_di', 'Barrier for switches in a hazardous area', 'Barrier DI', [W('category', '=', 'instrument'), W('ex', '=', 'yes'), W('DI', '>', 0)],
    [G('Switch amplifier', 'interface', 'Ex i switch amplifier, 24 V DC, certified for the zone', [W('ex', 'filled'), W('input', 'has', 'switch')], { per: 'DI' })],
    'The switch is in a hazardous area, so its energy must be limited', { advice: 'Hazardous area: confirm the zone, gas group and temperature class, and check every Ex i loop calculation. BES does not do this.' }),
  R(100, 'ex_motor', 'Motor or valve in a hazardous area', 'Ex advice', [W('category', '!=', 'instrument'), W('ex', '=', 'yes')], [], 'Equipment in a hazardous area needs its own certificate', { advice: 'Motors, valves and panels in a hazardous area must be certified for the zone, including their cable glands.' }),
  R(110, 'enclosure_out', 'Outdoor panel', 'Enclosure', [...PANEL, W('location', '=', 'outdoor')],
    [G('Enclosure', 'enclosure', 'Control panel enclosure, IP55 or higher, with sun cover and anti-condensation heater; size not estimated')], 'The panel stands outdoors, in sun and rain'),
  R(120, 'enclosure_in', 'Indoor panel', 'Enclosure', [...PANEL, W('location', '=', 'indoor')],
    [G('Enclosure', 'enclosure', 'Control panel enclosure, IP54; size not estimated')], 'The panel stands indoors, where dust is the main risk'),
  R(130, 'psu', 'Panel supply and protection', 'Panel supply', PANEL,
    [G('24 V DC supply', 'psu', '24 V DC power supply; current to be set from the final load list'), G('Main switch', 'misc', 'Main switch, lockable, {voltage} V; rating from the single-line diagram'), G('Surge protection', 'misc', 'Surge protective device for the incoming supply, {voltage} V')],
    'Every control panel needs a 24 V DC supply, a lockable main switch and surge protection'),
  R(140, 'phase', 'Phase monitoring', 'Phase monitoring', [...PANEL, W('motors3', '>', 0)],
    [G('Phase monitoring relay', 'relay', 'Phase failure, sequence and undervoltage relay, {voltage} V 3-phase')], 'Three-phase motors are damaged when they run on a lost or reversed phase'),
  R(150, 'estop', 'Emergency stop', 'Emergency stop', [...PANEL, W('motors', '>', 0)],
    [G('Emergency stop', 'misc', 'Emergency stop button and safety relay; category from the risk assessment')], 'Motors need an emergency stop that works without the PLC', { advice: 'The emergency stop category and performance level must come from a risk assessment. BES does not calculate them.' }),
  R(160, 'ups', 'Backup for the control supply', 'Control backup', [...PANEL, W('unstable', '=', 'yes')],
    [G('24 V DC backup', 'psu', '24 V DC UPS module with battery for the PLC and instruments')], 'The mains supply fails often, and the PLC should ride through the changeover'),
  R(170, 'hmi', 'Operator display', 'Operator display', [...PANEL, W('hmi', '=', 'yes')], [G('Operator display', 'misc', 'Operator touch display for the panel door, Ethernet')], 'The operator needs to see and change values at the panel'),
];

const RA = 'Rockwell Automation', SE = 'Schneider Electric', SI = 'Siemens';
const C = (manufacturer, partNumber, max, source, extra = {}) => ({ manufacturer, partNumber, max, di: null, do: null, source, ...extra });
const X = (fn, spec, per = 'job', extra = {}) => ({ fn, spec, per, manufacturer: '', partNumber: '', ...extra });
const P = (order, id, name, series, cpus, extras = [], note = '') => ({ id: `pf_${id}`, kind: 'platform', order, name, series, cpus, extras, note, enabled: true, builtin: V, edited: false, status: 'starter' });
const SM1200 = 'Siemens S7-1200 system manual, table 1-1', NC = 'not confirmed';
const TM221 = 'Schneider TM221 data sheets', TM241 = 'Schneider M241 hardware guide';

export const PLATFORMS = [
  P(10, 'clx5380', 'Rockwell CompactLogix 5380', 'Compact 5000', [C(RA, '5069-L306ER', 8, 'Rockwell product page of 5069-L306ER')],
    [X('Controller terminal kit', 'Terminal block kit for the CompactLogix 5380 controller, screw or spring (sold separately)'), X('Module terminal block', '18-pin terminal block for a Compact 5000 I/O module, screw or spring (sold separately)', 'module')]),
  P(20, 's71500', 'Siemens S7-1500', 'S7-1500', [C(SI, '6ES7513-1AM03-0AB0', 31, 'Siemens data sheet 6ES7513-1AM03-0AB0: CPU + 31 modules')],
    [X('Front connector', '40-pin front connector for an S7-1500 module', 'module'), X('Mounting rail', 'S7-1500 mounting rail; length from the panel layout'), X('Memory card', 'SIMATIC memory card for the CPU')]),
  P(30, 'et200sp', 'Siemens S7-1500 with ET 200SP remote I/O', 'ET 200SP', [C(SI, '6ES7513-1AM03-0AB0', 32, 'Siemens data sheet 6ES7155-6AU01-0BN0: up to 32 I/O modules')],
    [X('Remote I/O head', 'ET 200SP PROFINET interface module', 'job', { manufacturer: SI, partNumber: '6ES7155-6AU01-0BN0' }), X('BaseUnit', 'ET 200SP BaseUnit', 'module', { manufacturer: SI, partNumber: '6ES7193-6BP00-0DA0' }), X('Memory card', 'SIMATIC memory card for the CPU')],
    'The 32-module limit is that of the ET 200SP station. Check the BaseUnit type for each module.'),
  P(40, 'micro850', 'Rockwell Micro850', 'Micro800 2085', [C(RA, '2080-L50E-24QBB', 4, 'Rockwell Micro800 online help: up to four expansion modules')],
    [X('Bus terminator', 'Micro800 expansion bus terminator', 'bus', { manufacturer: RA, partNumber: '2085-ECR' })]),
  P(50, 'micro870', 'Rockwell Micro870', 'Micro800 2085', [C(RA, '2080-L70E-24QBB', 8, 'Rockwell Micro800 online help: up to eight with an expansion power supply')],
    [X('Bus terminator', 'Micro800 expansion bus terminator', 'bus', { manufacturer: RA, partNumber: '2085-ECR' })], 'More than four modules need a Micro800 expansion power supply: add it by hand.'),
  P(60, 'm221', 'Schneider Modicon M221', 'Modicon TM3', [C(SE, 'TM221CE16T', 7, TM221), C(SE, 'TM221CE24T', 7, TM221, { di: 14, do: 10 }), C(SE, 'TM221CE40T', 7, TM221, { di: 24, do: 16 })]),
  P(70, 'm241', 'Schneider Modicon M241', 'Modicon TM3', [C(SE, 'TM241CE24T', 7, TM241, { di: 14, do: 10 }), C(SE, 'TM241CEC24T', 7, TM241, { di: 14, do: 10 })]),
  P(80, 'm580', 'Schneider Modicon M580', 'Modicon X80', [C(SE, 'BMEP581020', null, NC), C(SE, 'BMEP582040', null, NC)],
    [X('Rack', 'X80 rack, 8 slots', 'job', { manufacturer: SE, partNumber: 'BMEXBP0800' }), X('Rack power supply', 'X80 rack power supply module'), X('Module terminal block', '20-way terminal block for an X80 I/O module', 'module')], 'Check that the modules fit the free slots of one rack.'),
  P(90, 's71200g2', 'Siemens S7-1200 G2', 'S7-1200 G2', [C(SI, '6ES7212-1AG50-0XB0', null, NC), C(SI, '6ES7214-1AH50-0XB0', null, NC)], [X('Memory card', 'SIMATIC memory card for the CPU')], 'G2 module limits are given two ways in Siemens\' own overview, so BES does not check them. First-generation modules are not offered with a G2 CPU.'),
  P(100, 's71200', 'Siemens S7-1200, first generation (being discontinued)', 'S7-1200', [C(SI, '6ES7211-1AE40-0XB0', 0, SM1200), C(SI, '6ES7212-1AE40-0XB0', 2, SM1200), C(SI, '6ES7214-1AG40-0XB0', 8, SM1200), C(SI, '6ES7215-1AG40-0XB0', 8, 'Siemens Industry Mall, S7-1200 overview')]),
];

export const DEFAULT_ADVISOR = [...TYPES, ...RULES, ...PLATFORMS];
