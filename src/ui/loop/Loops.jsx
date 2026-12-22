// Loops: loop list -> junction boxes -> loop sheets -> issue.
// Works on the same rows, cables and typicals as Panel Designer, so a loop sheet always agrees with the panel.
import { useMemo } from 'preact/hooks';
import { useApp, navigate } from '../state.js';
import { deriveLoops } from '../../loop/derive.js';
import { usePanel, PanelPicker } from '../panel/Panel.jsx';
import { sheetSizeOf } from '../panel/PanelOut.jsx';
import { LoopList, BoxesStep } from './LoopList.jsx';
import { LoopSheets, LoopIssue } from './LoopOut.jsx';

export const LOOP_STEPS = [
  { id: 'list', label: 'Loop list' },
  { id: 'boxes', label: 'Junction boxes' },
  { id: 'sheets', label: 'Loop sheets' },
  { id: 'lissue', label: 'Issue' },
];

const STEP = { list: LoopList, boxes: BoxesStep, sheets: LoopSheets, lissue: LoopIssue };

export function Loops() {
  const route = useApp((s) => s.route);
  const step = STEP[route.lstep] ? route.lstep : 'list';
  const ctx = usePanel();
  const { project, panels, panel, store, d } = ctx;
  const size = panel ? sheetSizeOf(project, panel) : 'A4';
  const loops = useMemo(() => (panel ? deriveLoops(project, panel, d, { size }) : []), [project, panel, d, size]);
  if (!store) return <div class="page"><p>Loading library…</p></div>;
  const Step = STEP[step];
  return (
    <div class="page panel-page" data-testid={`loop-step-${step}`}>
      {panel && <PanelPicker panels={panels} panel={panel} />}
      {!panel ? (
        <div class="empty-state"><p>Loop sheets are made from a panel's I/O list. Add a panel first, also when the panel is an existing one made by others.</p><button class="primary" onClick={() => navigate({ tab: 'panel', pstep: 'panels' })}>Open Panel Designer</button></div>
      ) : !loops.length ? (
        <div class="empty-state"><p>Panel {panel.tag} has no I/O list yet.</p><button class="primary" onClick={() => navigate({ tab: 'panel', pstep: 'io' })}>Open the I/O list</button></div>
      ) : <Step key={panel.id} {...ctx} loops={loops} size={size} />}
    </div>
  );
}
