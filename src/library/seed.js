// Parts that ship with BES as empty templates: part numbers and technical fields only, never prices.
// Every part number was checked on 19 Dec 2026 against the maker's own web site or literature; the source is
// kept on each item. Parts that could not be confirmed there were left out rather than guessed.
import { createItem } from './model.js';

const V = '2026-12-19';
const SIE = (pn) => `https://mall.industry.siemens.com (search ${pn})`;
const RA = (pn) => `https://www.rockwellautomation.com/en-us/products/details.${pn}.html`;
const SE = (pn) => `https://www.se.com/ww/en/product/${pn}/`;

const S7_1200_G1 = 'S7-1200 G1: Siemens announced discontinuation on 01.11.2026; new parts until 01.10.2027, then spare parts only. Consider the G2 CPU for new panels.';

// [manufacturer, partNumber, description, category, tech, source, lifecycle note]
const ROWS = [
  // Siemens S7-1200 (G1 and G2)
  ['Siemens', '6ES7211-1AE40-0XB0', 'SIMATIC S7-1200 CPU 1211C, DC/DC/DC, 6 DI / 4 DO / 2 AI', 'plc-cpu', { series: 'S7-1200 G1', di: 6, do: 4, ai: 2, supply: '24 V DC' }, SIE('6ES7211-1AE40-0XB0'), S7_1200_G1],
  ['Siemens', '6ES7212-1AE40-0XB0', 'SIMATIC S7-1200 CPU 1212C, DC/DC/DC, 8 DI / 6 DO / 2 AI', 'plc-cpu', { series: 'S7-1200 G1', di: 8, do: 6, ai: 2, supply: '24 V DC' }, SIE('6ES7212-1AE40-0XB0'), S7_1200_G1],
  ['Siemens', '6ES7214-1AG40-0XB0', 'SIMATIC S7-1200 CPU 1214C, DC/DC/DC, 14 DI / 10 DO / 2 AI', 'plc-cpu', { series: 'S7-1200 G1', di: 14, do: 10, ai: 2, supply: '24 V DC', memory: '150 KB' }, 'https://mall.industry.siemens.com/mall/en/in/Catalog/Product/6ES7214-1AG40-0XB0', S7_1200_G1],
  ['Siemens', '6ES7215-1AG40-0XB0', 'SIMATIC S7-1200 CPU 1215C, DC/DC/DC, 14 DI / 10 DO / 2 AI / 2 AO', 'plc-cpu', { series: 'S7-1200 G1', di: 14, do: 10, ai: 2, ao: 2, supply: '24 V DC' }, 'Siemens "SIMATIC S7-1200 G2 migration overview"', S7_1200_G1],
  ['Siemens', '6ES7212-1AG50-0XB0', 'SIMATIC S7-1200 G2 CPU 1212C, DC/DC/DC, 8 DI / 6 DO', 'plc-cpu', { series: 'S7-1200 G2', di: 8, do: 6, supply: '24 V DC' }, 'Siemens "SIMATIC S7-1200 G2 migration overview"', 'Successor of 6ES7212-1AE40-0XB0. Check signal-module compatibility in the TIA Selection Tool.'],
  ['Siemens', '6ES7214-1AH50-0XB0', 'SIMATIC S7-1200 G2 CPU 1214C, DC/DC/DC, 14 DI / 10 DO', 'plc-cpu', { series: 'S7-1200 G2', di: 14, do: 10, supply: '24 V DC' }, 'Siemens "SIMATIC S7-1200 G2 migration overview"', 'Successor of 6ES7214-1AG40-0XB0. Check signal-module compatibility in the TIA Selection Tool.'],
  ['Siemens', '6ES7221-1BH32-0XB0', 'SIMATIC S7-1200 SM 1221 digital input, 16 DI 24 V DC', 'plc-io', { series: 'S7-1200', channels: 16, signal: 'DI', range: '24 V DC' }, 'https://support.industry.siemens.com/cs/products/6es7221-1bh32-0xb0', S7_1200_G1],
  ['Siemens', '6ES7222-1BH32-0XB0', 'SIMATIC S7-1200 SM 1222 digital output, 16 DQ 24 V DC', 'plc-io', { series: 'S7-1200', channels: 16, signal: 'DO', range: '24 V DC' }, SIE('6ES7222-1BH32-0XB0'), S7_1200_G1],
  ['Siemens', '6ES7231-4HD32-0XB0', 'SIMATIC S7-1200 SM 1231 analogue input, 4 AI', 'plc-io', { series: 'S7-1200', channels: 4, signal: 'AI' }, 'https://sieportal.siemens.com/en-rs/products-services/detail/6ES7231-4HD32-0XB0', S7_1200_G1],
  ['Siemens', '6ES7232-4HB32-0XB0', 'SIMATIC S7-1200 SM 1232 analogue output, 2 AQ', 'plc-io', { series: 'S7-1200', channels: 2, signal: 'AO' }, SIE('6ES7232-4HB32-0XB0'), S7_1200_G1],
  // Siemens S7-1500
  ['Siemens', '6ES7513-1AM03-0AB0', 'SIMATIC S7-1500 CPU 1513-1 PN', 'plc-cpu', { series: 'S7-1500', comms: 'PROFINET' }, 'Siemens manual "CPU 1513-1 PN (6ES7513-1AM03-0AB0)"', ''],
  ['Siemens', '6ES7521-1BL00-0AB0', 'SIMATIC S7-1500 digital input DI 32x24VDC HF', 'plc-io', { series: 'S7-1500', channels: 32, signal: 'DI', range: '24 V DC' }, 'Siemens manual "DI 32x24VDC HF (6ES7521-1BL00-0AB0)"', 'Needs a 40-pin front connector (order separately).'],
  ['Siemens', '6ES7522-1BL01-0AB0', 'SIMATIC S7-1500 digital output DQ 32x24VDC/0.5A HF', 'plc-io', { series: 'S7-1500', channels: 32, signal: 'DO', range: '24 V DC 0.5 A' }, 'Siemens manual "DQ 32x24VDC/0.5A HF (6ES7522-1BL01-0AB0)"', 'Needs a 40-pin front connector (order separately).'],
  ['Siemens', '6ES7531-7KF00-0AB0', 'SIMATIC S7-1500 analogue input AI 8xU/I/RTD/TC ST', 'plc-io', { series: 'S7-1500', channels: 8, signal: 'AI', range: 'U / I / RTD / TC' }, 'Siemens manual "AI 8xU/I/RTD/TC ST (6ES7531-7KF00-0AB0)"', 'Needs a 40-pin front connector (order separately).'],
  // Siemens ET 200SP
  ['Siemens', '6ES7155-6AU01-0BN0', 'SIMATIC ET 200SP interface module IM 155-6 PN ST', 'plc-cpu', { series: 'ET 200SP', comms: 'PROFINET' }, 'Siemens manual "IM 155-6 PN ST (6ES7155-6AU01-0BN0)"', ''],
  ['Siemens', '6ES7193-6BP00-0DA0', 'SIMATIC ET 200SP BaseUnit type A0, BU15-P16+A0+2D', 'plc-acc', { series: 'ET 200SP', fits: 'I/O modules, new potential group' }, 'https://support.industry.siemens.com/cs/products/6es7193-6bp00-0da0', ''],
  ['Siemens', '6ES7131-6BH01-0BA0', 'SIMATIC ET 200SP digital input DI 16x24VDC ST', 'plc-io', { series: 'ET 200SP', channels: 16, signal: 'DI', range: '24 V DC' }, 'Siemens manual "DI 16x24VDC ST (6ES7131-6BH01-0BA0)"', 'Needs a BaseUnit.'],
  ['Siemens', '6ES7132-6BH01-0BA0', 'SIMATIC ET 200SP digital output DQ 16x24VDC/0.5A ST', 'plc-io', { series: 'ET 200SP', channels: 16, signal: 'DO', range: '24 V DC 0.5 A' }, 'Siemens manual "DQ 16x24VDC/0.5A ST (6ES7132-6BH01-0BA0)"', 'Needs a BaseUnit.'],
  ['Siemens', '6ES7134-6GD01-0BA1', 'SIMATIC ET 200SP analogue input AI 4xI 2-/4-wire ST', 'plc-io', { series: 'ET 200SP', channels: 4, signal: 'AI', range: '4-20 mA', wiring: '2-/4-wire' }, 'Siemens manual "AI 4xI 2-/4-wire ST (6ES7134-6GD01-0BA1)"', 'Needs a BaseUnit.'],
  // Rockwell CompactLogix 5380 + Compact 5000 I/O
  ['Rockwell Automation', '5069-L306ER', 'CompactLogix 5380 controller, 600 KB user memory, 8 local I/O modules, 16 EtherNet/IP devices', 'plc-cpu', { series: 'CompactLogix 5380', comms: '2 x 1 Gb Ethernet', memory: '600 KB' }, RA('5069-L306ER'), ''],
  ['Rockwell Automation', '5069-IB16', 'Compact 5000 I/O, 16-channel 24 V DC sink input module', 'plc-io', { series: 'Compact 5000', channels: 16, signal: 'DI', range: '24 V DC', wiring: 'sink' }, RA('5069-IB16'), ''],
  ['Rockwell Automation', '5069-OB16', 'Compact 5000 I/O, 16-channel 24 V DC source output module', 'plc-io', { series: 'Compact 5000', channels: 16, signal: 'DO', range: '24 V DC', wiring: 'source' }, RA('5069-ob16'), ''],
  ['Rockwell Automation', '5069-IF8', 'Compact 5000 I/O, 8-channel current/voltage analogue input module', 'plc-io', { series: 'Compact 5000', channels: 8, signal: 'AI', range: 'current / voltage' }, 'Rockwell 5069-TD001 Compact 5000 I/O specifications', ''],
  ['Rockwell Automation', '5069-OF4', 'Compact 5000 I/O, 4-channel current/voltage analogue output module', 'plc-io', { series: 'Compact 5000', channels: 4, signal: 'AO', range: 'current / voltage' }, 'Rockwell 5069-TD001 Compact 5000 I/O specifications', ''],
  ['Rockwell Automation', '5069-IY4', 'Compact 5000 I/O, 4-channel current/voltage/RTD/thermocouple input module', 'plc-io', { series: 'Compact 5000', channels: 4, signal: 'AI', range: 'I / U / RTD / TC' }, 'Rockwell 5069-TD001 Compact 5000 I/O specifications', ''],
  // Rockwell Micro800
  ['Rockwell Automation', '2080-L50E-24QBB', 'Micro850 controller, 14 x 24 V DC/AC inputs, 10 x 24 V DC source outputs, Ethernet', 'plc-cpu', { series: 'Micro850', di: 14, do: 10, supply: '24 V DC', comms: 'EtherNet/IP' }, RA('2080-L50E-24QBB'), ''],
  ['Rockwell Automation', '2080-L70E-24QBB', 'Micro870 EtherNet/IP controller, 14 x 24 V DC/AC inputs, 10 x 24 V DC source outputs, 24 V DC power', 'plc-cpu', { series: 'Micro870', di: 14, do: 10, supply: '24 V DC', comms: 'EtherNet/IP' }, RA('2080-L70E-24QBB'), ''],
  ['Rockwell Automation', '2085-IQ16', 'Micro800 expansion I/O, 16-point 12/24 V DC sink/source input', 'plc-io', { series: 'Micro800 2085', channels: 16, signal: 'DI', range: '12/24 V DC', wiring: 'sink/source' }, RA('2085-IQ16'), ''],
  ['Rockwell Automation', '2085-OB16', 'Micro800 expansion I/O, 16-point 12/24 V DC source transistor output', 'plc-io', { series: 'Micro800 2085', channels: 16, signal: 'DO', range: '12/24 V DC', wiring: 'source' }, 'Rockwell 2080-UM003 Micro800 Expansion I/O user manual', ''],
  ['Rockwell Automation', '2085-IF4', 'Micro800 expansion I/O, 4-channel isolated voltage/current analogue input', 'plc-io', { series: 'Micro800 2085', channels: 4, signal: 'AI', range: '±10 V, 0-20 mA' }, RA('2085-if4'), ''],
  ['Rockwell Automation', '2085-OF4', 'Micro800 expansion I/O, 4-channel isolated voltage/current analogue output', 'plc-io', { series: 'Micro800 2085', channels: 4, signal: 'AO', range: 'voltage / current' }, 'Rockwell 2080-UM003 Micro800 Expansion I/O user manual', ''],
  ['Rockwell Automation', '2085-ECR', 'Micro800 2085 bus terminator', 'plc-acc', { series: 'Micro800 2085', fits: 'end of 2085 expansion bus' }, 'Rockwell 2080-UM003 Micro800 Expansion I/O user manual', 'One needed at the end of every 2085 expansion bus.'],
  // Schneider Modicon M221 / M241 / TM3
  ['Schneider Electric', 'TM221CE16T', 'Modicon M221 logic controller, 16 IO (9 DI, 7 DO transistor PNP), Ethernet', 'plc-cpu', { series: 'Modicon M221', di: 9, do: 7, comms: 'Ethernet' }, SE('TM221CE16T'), ''],
  ['Schneider Electric', 'TM221CE24T', 'Modicon M221 logic controller, 24 IO, transistor PNP, Ethernet', 'plc-cpu', { series: 'Modicon M221', comms: 'Ethernet' }, SE('TM221CE24T'), ''],
  ['Schneider Electric', 'TM221CE40T', 'Modicon M221 logic controller, 40 IO, transistor PNP, Ethernet', 'plc-cpu', { series: 'Modicon M221', comms: 'Ethernet' }, SE('TM221CE40T'), ''],
  ['Schneider Electric', 'TM241CE24T', 'Modicon M241 logic controller, 24 IO, transistor PNP, Ethernet', 'plc-cpu', { series: 'Modicon M241', comms: 'Ethernet' }, SE('TM241CE24T'), ''],
  ['Schneider Electric', 'TM241CEC24T', 'Modicon M241 logic controller, 24 IO, transistor PNP, Ethernet, CAN master', 'plc-cpu', { series: 'Modicon M241', comms: 'Ethernet, CANopen master' }, SE('TM241CEC24T'), ''],
  ['Schneider Electric', 'TM3DI16', 'Modicon TM3 discrete input module, 16 inputs, screw, 24 V DC', 'plc-io', { series: 'Modicon TM3', channels: 16, signal: 'DI', range: '24 V DC' }, SE('TM3DI16'), ''],
  ['Schneider Electric', 'TM3DQ16T', 'Modicon TM3 discrete output module, 16 transistor PNP outputs, screw', 'plc-io', { series: 'Modicon TM3', channels: 16, signal: 'DO', wiring: 'PNP' }, SE('TM3DQ16T'), ''],
  ['Schneider Electric', 'TM3AI4', 'Modicon TM3 analogue input module, 4 inputs, screw, 24 V DC', 'plc-io', { series: 'Modicon TM3', channels: 4, signal: 'AI' }, SE('TM3AI4'), ''],
  ['Schneider Electric', 'TM3AQ2', 'Modicon TM3 analogue output module, 2 outputs, screw, 24 V DC', 'plc-io', { series: 'Modicon TM3', channels: 2, signal: 'AO' }, SE('TM3AQ2'), ''],
  // Schneider Modicon M580 + X80
  ['Schneider Electric', 'BMEP581020', 'Modicon M580 standalone processor, 4 MB, 61 Ethernet devices, 4 local I/O racks', 'plc-cpu', { series: 'Modicon M580', memory: '4 MB', comms: 'Ethernet' }, SE('BMEP581020'), ''],
  ['Schneider Electric', 'BMEP582040', 'Modicon M580 standalone processor, 8 MB, 61 Ethernet devices, 8 remote I/O racks of X80', 'plc-cpu', { series: 'Modicon M580', memory: '8 MB', comms: 'Ethernet' }, SE('BMEP582040'), ''],
  ['Schneider Electric', 'BMEXBP0800', 'Modicon X80 rack, 8 slots, Ethernet backplane', 'plc-acc', { series: 'Modicon X80', fits: 'M580 CPU and X80 modules' }, SE('BMEXBP0800'), 'Needs an X80 power supply module (order separately).'],
  ['Schneider Electric', 'BMXDDI1602', 'Modicon X80 discrete input module, 16 inputs, 24 V DC positive', 'plc-io', { series: 'Modicon X80', channels: 16, signal: 'DI', range: '24 V DC' }, SE('BMXDDI1602'), ''],
  ['Schneider Electric', 'BMXDDO1602', 'Modicon X80 discrete output module, 16 transistor outputs, 24 V DC positive', 'plc-io', { series: 'Modicon X80', channels: 16, signal: 'DO', range: '24 V DC' }, SE('BMXDDO1602'), ''],
  ['Schneider Electric', 'BMXAMI0410', 'Modicon X80 analogue isolated input module, 4 inputs, 0/4-20 mA, ±10 V', 'plc-io', { series: 'Modicon X80', channels: 4, signal: 'AI', range: '0/4-20 mA, ±10 V' }, SE('BMXAMI0410'), ''],
  ['Schneider Electric', 'BMXAMO0410', 'Modicon X80 analogue isolated output module, 4 outputs, 0/4-20 mA, ±10 V', 'plc-io', { series: 'Modicon X80', channels: 4, signal: 'AO', range: '0/4-20 mA, ±10 V' }, SE('BMXAMO0410'), ''],
];

export const SEED_VERIFIED_ON = V;
export const SEED_COUNT = ROWS.length;

export function seedItems() {
  return ROWS.map(([manufacturer, partNumber, description, category, tech, source, lifecycle]) => createItem({
    id: `seed_${partNumber.replace(/[^A-Za-z0-9]/g, '')}`,
    manufacturer, partNumber, description, category, tech,
    seed: { source, verifiedOn: V, lifecycle: lifecycle || '' },
    notes: lifecycle || '',
  }));
}
