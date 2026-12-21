import { cleanup, fireEvent, render, screen, within } from '@testing-library/preact';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ChannelsSection, profileSummary } from '@/entrypoints/options/ChannelsSection';
import { moveItem, TextSection } from '@/entrypoints/options/TextSection';
import type { FilterRule, Settings, SettingsPatch } from '@/lib/settings/schema';
import { settings, VOICES } from './ui-fixtures';

afterEach(cleanup);

const userRule: FilterRule = {
  id: 'mia',
  label: 'Quitar eh',
  pattern: '\\beh\\b',
  replacement: '',
  enabled: true,
  caseSensitive: false,
};

function setupText(over: Partial<Settings> = {}) {
  const onUpdate = vi.fn<(patch: SettingsPatch) => void>();
  const onSay = vi.fn();
  const view = render(<TextSection settings={settings(over)} onUpdate={onUpdate} onSay={onSay} />);
  const preview = () => screen.getByTestId('text-preview').querySelector('p')?.textContent;
  const typeSample = (text: string) =>
    fireEvent.input(screen.getByLabelText('Prueba con un texto'), { target: { value: text } });
  return { onUpdate, onSay, view, preview, typeSample };
}

describe('Texto que se lee: vista previa', () => {
  it('aplica las reglas incluidas al texto de prueba', () => {
    const { preview, typeSample } = setupText();
    typeSample('[Música] Hola 😀');
    expect(preview()).toBe('Hola');
  });

  it('avisa cuando la frase no se leería', () => {
    const { preview, typeSample } = setupText();
    typeSample('[Aplausos]');
    expect(preview()).toBe('(nada: esta frase no se leerá)');
  });

  it('cambia al momento con lo que hay guardado (diccionario incluido)', () => {
    const dictionary = [
      { id: 'd', word: 'IA', say: 'inteligencia artificial', caseSensitive: false },
    ];
    const { preview, typeSample } = setupText({ dictionary });
    typeSample('Hablo de IA');
    expect(preview()).toBe('Hablo de inteligencia artificial');
  });
});

describe('Texto que se lee: reglas', () => {
  it('una expresión mal escrita muestra el error y no se guarda', () => {
    const { onUpdate } = setupText({ filters: [userRule] });
    const input = screen.getByLabelText('Buscar (expresión regular)');

    fireEvent.input(input, { target: { value: '(eh' } });

    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByText(/^La expresión no es válida/)).toBeTruthy();
    expect(onUpdate).not.toHaveBeenCalled();
  });

  it('una expresión válida se guarda (con espera para no escribir a cada tecla)', () => {
    const { onUpdate } = setupText({ filters: [userRule] });
    fireEvent.input(screen.getByLabelText('Buscar (expresión regular)'), {
      target: { value: 'e+h' },
    });
    expect(onUpdate).toHaveBeenCalledWith(
      { filters: [{ ...userRule, pattern: 'e+h' }] },
      { debounceMs: 300 },
    );
  });

  it('añadir crea una regla apagada al final', () => {
    const { onUpdate } = setupText({ filters: [userRule] });
    fireEvent.click(screen.getByRole('button', { name: 'Añadir regla' }));
    const filters = onUpdate.mock.calls[0]?.[0].filters ?? [];
    expect(filters).toHaveLength(2);
    expect(filters[1]).toMatchObject({ pattern: '', enabled: false, label: 'Regla nueva' });
  });

  it('las incluidas no se pueden borrar; las propias sí', () => {
    const base = settings().filters;
    const { onUpdate } = setupText({ filters: [...base, userRule] });
    expect(screen.queryByRole('button', { name: 'Borrar «Quitar emojis»' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Borrar «Quitar eh»' }));
    expect(onUpdate).toHaveBeenCalledWith({ filters: base }, {});
  });

  it('subir cambia el orden en que se aplican', () => {
    const base = settings().filters;
    const { onUpdate } = setupText({ filters: [...base, userRule] });
    fireEvent.click(screen.getByRole('button', { name: 'Subir «Quitar eh»' }));
    const ids = onUpdate.mock.calls[0]?.[0].filters?.map((r) => r.id);
    expect(ids).toEqual(['sound-tags', 'emojis', 'mia', 'acronyms']);
  });

  it('moveItem no se sale de la lista', () => {
    expect(moveItem([1, 2, 3], 0, -1)).toEqual([1, 2, 3]);
    expect(moveItem([1, 2, 3], 2, 1)).toEqual([1, 2, 3]);
    expect(moveItem([1, 2, 3], 1, 1)).toEqual([1, 3, 2]);
  });
});

describe('Texto que se lee: diccionario', () => {
  it('añade una palabra y no deja repetirla', () => {
    const dictionary = [{ id: 'd', word: 'GIF', say: 'yif', caseSensitive: false }];
    const { onUpdate } = setupText({ dictionary });
    const add = screen.getByRole('button', { name: 'Añadir' });

    fireEvent.input(screen.getByLabelText('Palabra'), { target: { value: 'gif' } });
    expect(screen.getByText('Esa palabra ya está en el diccionario.')).toBeTruthy();
    expect(add.hasAttribute('disabled')).toBe(true);

    fireEvent.input(screen.getByLabelText('Palabra'), { target: { value: 'Kubernetes' } });
    fireEvent.input(screen.getByLabelText('Se dice'), { target: { value: 'kubernetis' } });
    fireEvent.click(add);

    const saved = onUpdate.mock.calls[0]?.[0].dictionary;
    expect(saved?.[1]).toMatchObject({ word: 'Kubernetes', say: 'kubernetis' });
  });

  it('«Oír» lee cómo se dice la palabra', () => {
    const dictionary = [{ id: 'd', word: 'GIF', say: 'yif', caseSensitive: false }];
    const { onSay } = setupText({ dictionary });
    fireEvent.click(screen.getByRole('button', { name: 'Oír «GIF»' }));
    expect(onSay).toHaveBeenCalledWith('yif');
  });
});

describe('Canales', () => {
  const profile = {
    name: 'Canal de cocina',
    voiceByLang: { es: VOICES[0]?.id ?? 'x' },
    speed: 1.25,
    translate: { enabled: true, target: 'es' },
    updatedAt: 1,
  };

  it('sin perfiles explica cómo crearlos', () => {
    render(<ChannelsSection settings={settings()} voices={VOICES} onUpdate={vi.fn()} />);
    expect(screen.getByText(/Recordar para este canal/)).toBeTruthy();
  });

  it('una tarjeta por perfil con su resumen; borrar quita solo ese', () => {
    const onUpdate = vi.fn();
    const channelProfiles = { UC1: profile, UC2: { ...profile, name: 'Otro', updatedAt: 2 } };
    render(
      <ChannelsSection
        settings={settings({ channelProfiles })}
        voices={VOICES}
        onUpdate={onUpdate}
      />,
    );
    const card = within(screen.getByTestId('channel-UC1'));
    expect(card.getByRole('heading', { name: 'Canal de cocina' })).toBeTruthy();
    expect(card.getByText('Velocidad: 1,25×')).toBeTruthy();

    fireEvent.click(card.getByRole('button', { name: 'Borrar el perfil de Canal de cocina' }));
    expect(onUpdate).toHaveBeenCalledWith({ channelProfiles: { UC2: channelProfiles.UC2 } });
  });

  it('el resumen usa el nombre de la voz si se conoce', () => {
    const name = VOICES[0]?.name ?? '';
    expect(profileSummary(profile, VOICES)[0]).toContain(name);
    expect(profileSummary({ name: 'x', updatedAt: 0 }, VOICES)).toEqual([]);
  });
});
