import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { Camera } from '../camera/Camera';
import type { ToolPointer } from '../tools/types';
import { InputController, penIntent, type InputTarget, type ToolOverride } from './InputController';

type Call = string;

/** Destino falso que anota cada gesto como texto: "down:hand@10", "move@20", "up@30". */
function fakeTarget(calls: Call[]): InputTarget {
  return {
    camera: new Camera(),
    inputSettings: () => ({ wheelMode: 'pan', touchMode: 'navigate' }),
    routeDown: (p: ToolPointer, override: ToolOverride | null) =>
      calls.push(`down:${override ?? 'active'}@${p.screen.x}`),
    routeMove: (p: ToolPointer, isDown: boolean, hover?: ToolOverride | null) =>
      calls.push(isDown ? `move@${p.screen.x}` : `hover:${hover ?? 'active'}@${p.screen.x}`),
    routeUp: (p: ToolPointer) => calls.push(`up@${p.screen.x}`),
    routeCancel: () => calls.push('cancel'),
    routeDoubleClick: () => {},
  };
}

function fakeSurface(): HTMLElement {
  const surface = new EventTarget() as EventTarget & Record<string, unknown>;
  surface.getBoundingClientRect = () => ({ left: 0, top: 0, width: 800, height: 600 });
  surface.setPointerCapture = () => {};
  return surface as unknown as HTMLElement;
}

function pen(surface: HTMLElement, type: string, x: number, buttons: number, pressure: number, button = -1): void {
  const event = new Event(type, { cancelable: true });
  Object.assign(event, { pointerType: 'pen', pointerId: 1, clientX: x, clientY: 0, buttons, button, pressure });
  surface.dispatchEvent(event);
}

describe('penIntent', () => {
  it('reconoce contacto y herramienta por los bits de buttons', () => {
    expect(penIntent(0, 0)).toEqual({ contact: false, tool: null });
    expect(penIntent(1, 0.4)).toEqual({ contact: true, tool: null });
    expect(penIntent(2, 0)).toEqual({ contact: false, tool: 'hand' });
    expect(penIntent(3, 0.4)).toEqual({ contact: true, tool: 'hand' });
    expect(penIntent(32, 0)).toEqual({ contact: false, tool: 'select' });
    expect(penIntent(32, 0.4)).toEqual({ contact: true, tool: 'select' });
  });
});

describe('InputController con lápiz', () => {
  let controller: InputController | null = null;

  beforeAll(() => {
    // El controlador escucha teclado en window; en node alcanza con un EventTarget.
    (globalThis as Record<string, unknown>).window ??= new EventTarget();
  });
  afterEach(() => controller?.destroy());

  function setup(): { surface: HTMLElement; calls: Call[] } {
    const calls: Call[] = [];
    const surface = fakeSurface();
    controller = new InputController(surface, fakeTarget(calls));
    return { surface, calls };
  }

  it('dibuja normal sin botones', () => {
    const { surface, calls } = setup();
    pen(surface, 'pointerdown', 10, 1, 0.5, 0);
    pen(surface, 'pointermove', 20, 1, 0.5);
    pen(surface, 'pointerup', 30, 0, 0, 0);
    expect(calls).toEqual(['down:active@10', 'move@20', 'up@30']);
  });

  it('botón lateral apretado en el aire: no empieza gesto hasta apoyar, y apoyar es mano', () => {
    const { surface, calls } = setup();
    pen(surface, 'pointerdown', 5, 2, 0, 2); // botón lateral sin tocar la pantalla
    pen(surface, 'pointermove', 10, 3, 0.5); // apoya la punta
    pen(surface, 'pointermove', 20, 3, 0.5);
    expect(calls).toEqual(['hover:hand@5', 'down:hand@10', 'move@20']);
  });

  it('soltar el botón lateral con la punta apoyada pasa de mano a dibujar ahí mismo', () => {
    const { surface, calls } = setup();
    pen(surface, 'pointerdown', 10, 3, 0.5, 0);
    pen(surface, 'pointermove', 20, 3, 0.5);
    pen(surface, 'pointermove', 30, 1, 0.5); // suelta el botón
    pen(surface, 'pointermove', 40, 1, 0.5);
    pen(surface, 'pointerup', 50, 0, 0, 0);
    expect(calls).toEqual(['down:hand@10', 'move@20', 'up@30', 'down:active@30', 'move@40', 'up@50']);
  });

  it('apretar el botón lateral mientras dibuja corta el trazo y pasa a mano', () => {
    const { surface, calls } = setup();
    pen(surface, 'pointerdown', 10, 1, 0.5, 0);
    pen(surface, 'pointermove', 20, 3, 0.5);
    expect(calls).toEqual(['down:active@10', 'up@20', 'down:hand@20']);
  });

  it('el segundo botón es selección temporal y al soltarlo vuelve a dibujar', () => {
    const { surface, calls } = setup();
    pen(surface, 'pointerdown', 10, 32, 0.5, 5);
    pen(surface, 'pointermove', 20, 32, 0.5);
    pen(surface, 'pointermove', 30, 1, 0.5);
    pen(surface, 'pointerup', 40, 0, 0, 0);
    expect(calls).toEqual(['down:select@10', 'move@20', 'up@30', 'down:active@30', 'up@40']);
  });

  it('levantar la punta con el botón todavía apretado termina el gesto', () => {
    const { surface, calls } = setup();
    pen(surface, 'pointerdown', 10, 3, 0.5, 0);
    pen(surface, 'pointermove', 20, 2, 0); // la punta se levanta, el botón sigue
    pen(surface, 'pointermove', 30, 2, 0);
    pen(surface, 'pointerup', 40, 0, 0, 2);
    expect(calls).toEqual(['down:hand@10', 'up@20', 'hover:hand@30', 'hover:active@40']);
  });
});
