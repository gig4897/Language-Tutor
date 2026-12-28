import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SAMPLE_IMAGE, SAMPLE_STRANDS } from '../sample/data';
import { AudioButton } from './AudioButton';
import { ImageFigure } from './ImageFigure';
import { LevelBadge } from './LevelBadge';
import { MicButton } from './MicButton';
import { formatAsOf, hostOf, ProvenanceNote } from './ProvenanceNote';
import { StrandBalance } from './StrandBalance';
import { Stream, StreamCard } from './StreamCard';

afterEach(cleanup);

describe('AudioButton', () => {
  it('plays when idle, stops when playing, and names itself for each state', () => {
    const onPlay = vi.fn();
    const onStop = vi.fn();
    const { rerender } = render(<AudioButton state="idle" onPlay={onPlay} onStop={onStop} label="Play this sentence" />);
    fireEvent.click(screen.getByRole('button', { name: 'Play this sentence' }));
    expect(onPlay).toHaveBeenCalledTimes(1);
    rerender(<AudioButton state="playing" onPlay={onPlay} onStop={onStop} />);
    fireEvent.click(screen.getByRole('button', { name: 'Stop audio' }));
    expect(onStop).toHaveBeenCalledTimes(1);
    rerender(<AudioButton state="loading" onPlay={onPlay} onStop={onStop} />);
    expect(screen.getByRole('button')).toHaveAttribute('aria-busy', 'true');
  });
});

describe('MicButton', () => {
  it('always offers typing instead, in every state', () => {
    const onType = vi.fn();
    const props = { onStart: vi.fn(), onStop: vi.fn(), onTypeInstead: onType };
    const { rerender } = render(<MicButton state="idle" {...props} />);
    for (const state of ['idle', 'listening', 'processing'] as const) {
      rerender(<MicButton state={state} {...props} />);
      expect(screen.getByRole('button', { name: 'Type instead' })).toBeInTheDocument();
    }
    rerender(<MicButton state="idle" unavailable unavailableReason="The microphone is off in your settings." {...props} />);
    expect(screen.queryByRole('button', { name: 'Start speaking' })).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('The microphone is off in your settings.');
    fireEvent.click(screen.getByRole('button', { name: 'Type instead' }));
    expect(onType).toHaveBeenCalled();
  });

  it('starts, then stops, and announces what it is doing', () => {
    const onStart = vi.fn();
    const onStop = vi.fn();
    const { rerender } = render(<MicButton state="idle" onStart={onStart} onStop={onStop} onTypeInstead={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Start speaking' }));
    expect(onStart).toHaveBeenCalled();
    rerender(<MicButton state="listening" level={0.5} onStart={onStart} onStop={onStop} onTypeInstead={() => {}} />);
    expect(screen.getByRole('status')).toHaveTextContent(/Listening/);
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    expect(onStop).toHaveBeenCalled();
  });
});

describe('provenance and images', () => {
  it('formats dates and hosts', () => {
    expect(formatAsOf('2026-11-18')).toBe('Nov 2026');
    expect(formatAsOf('2026-11')).toBe('Nov 2026');
    expect(formatAsOf('soon')).toBe('soon');
    expect(hostOf('https://www.rae.es/x')).toBe('rae.es');
  });

  it('ProvenanceNote shows the date and links each source safely', () => {
    render(<ProvenanceNote asOf="2026-11-18" sources={['https://dle.rae.es/padre', 'https://www.asale.org/damer/padre', 'https://example.org/c']} />);
    expect(screen.getByText('Nov 2026')).toHaveAttribute('datetime', '2026-11-18');
    const links = screen.getAllByRole('link');
    expect(links).toHaveLength(2);
    for (const link of links) {
      expect(link).toHaveAttribute('target', '_blank');
      expect(link.getAttribute('rel')).toContain('noopener');
    }
    expect(screen.getByText(/and 1 more/)).toBeInTheDocument();
  });

  it('ImageFigure always shows alt text and the credit line', () => {
    render(<ImageFigure image={SAMPLE_IMAGE} src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" />);
    expect(screen.getByRole('img', { name: SAMPLE_IMAGE.alt })).toBeInTheDocument();
    expect(screen.getByText(SAMPLE_IMAGE.caption)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Source/ })).toHaveAttribute('href', SAMPLE_IMAGE.sourceUrl);
    expect(screen.getByText(/CC0/)).toBeInTheDocument();
  });
});

describe('LevelBadge, StrandBalance and the stream', () => {
  it('LevelBadge reads as a level with its name and progress', () => {
    const { container } = render(<LevelBadge level="A1" progress={0.8} />);
    expect(container.textContent).toBe('Level A1, Beginner, 80% of the way to the next level');
  });

  it('StrandBalance gives each strand its share in text and marks what comes next', () => {
    render(<StrandBalance balance={SAMPLE_STRANDS} />);
    const items = screen.getAllByRole('listitem');
    expect(items).toHaveLength(4);
    expect(items[0]).toHaveTextContent('Listening & reading');
    expect(items[0]).toHaveTextContent("32% of this week's time; the aim is about 25%");
    expect(items[1]).toHaveTextContent('next up');
    expect(items[0]).not.toHaveTextContent('next up');
  });

  it('StrandBalance takes each centre mark from that strand’s own aim', () => {
    const { container } = render(<StrandBalance balance={{ ...SAMPLE_STRANDS, target: { input: 0.2, output: 0.2, language: 0.4, fluency: 0.2 } }} />);
    expect(Array.from(container.querySelectorAll('[data-target]')).map((el) => el.getAttribute('data-target'))).toEqual(['20', '20', '40', '20']);
    expect(screen.getAllByRole('listitem')[2]).toHaveTextContent('the aim is about 40%');
  });

  it('StrandBalance says so when there is nothing to show yet', () => {
    render(<StrandBalance balance={{ ms: { input: 0, output: 0, language: 0, fluency: 0 }, share: { input: 0, output: 0, language: 0, fluency: 0 }, mostNeeded: 'input' }} />);
    expect(screen.getByText(/No study time yet this week/)).toBeInTheDocument();
  });

  it('the stream is one ordered list; done cards fold to a line, upcoming ones are marked busy', () => {
    render(
      <Stream label="Today">
        <StreamCard state="done" kind="Review" summary="12 words" minutes={3} />
        <StreamCard kind="Story" reason="Balancing listening and reading" strand="input" minutes={4} title="At the counter" actions={<button>Continue</button>}>
          content
        </StreamCard>
        <StreamCard state="upcoming" kind="Conversation" />
      </Stream>,
    );
    const list = screen.getByRole('list', { name: 'Today' });
    expect(list.tagName).toBe('OL');
    const items = screen.getAllByRole('listitem');
    expect(items.map((item) => item.getAttribute('data-state'))).toEqual(['done', 'active', 'upcoming']);
    expect(items[0]).toHaveTextContent('Done: Review12 words3 min');
    expect(screen.getByRole('heading', { level: 2, name: 'At the counter' })).toBeInTheDocument();
    expect(screen.getByText('Balancing listening and reading')).toBeInTheDocument();
    expect(items[2]).toHaveAttribute('aria-busy', 'true');
  });
});
