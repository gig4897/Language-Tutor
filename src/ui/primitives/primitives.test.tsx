import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Button, Chip, Dialog, IconButton, RegisterTag, SegmentedControl, Sheet, Switch, Tab, TabList, TabPanel, Tabs, TextField, ToastProvider, useToast, VarietyTag } from './index';

afterEach(cleanup);

describe('Button', () => {
  it('stays focusable but inert when disabled or loading', () => {
    const onClick = vi.fn();
    const { rerender } = render(
      <Button disabled onClick={onClick}>
        Continue
      </Button>,
    );
    const button = screen.getByRole('button', { name: 'Continue' });
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(button).not.toHaveAttribute('disabled');
    fireEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
    rerender(
      <Button loading onClick={onClick}>
        Continue
      </Button>,
    );
    expect(button).toHaveAttribute('aria-busy', 'true');
    fireEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
    rerender(<Button onClick={onClick}>Continue</Button>);
    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('IconButton always has an accessible name', () => {
    render(<IconButton label="Search" icon={<svg />} />);
    expect(screen.getByRole('button', { name: 'Search' })).toBeInTheDocument();
  });
});

describe('SegmentedControl', () => {
  function Harness() {
    const [value, setValue] = useState<'a' | 'b' | 'c'>('a');
    return (
      <SegmentedControl
        label="Range"
        value={value}
        onChange={setValue}
        options={[
          { value: 'a', label: 'Week' },
          { value: 'b', label: 'Month' },
          { value: 'c', label: 'All' },
        ]}
      />
    );
  }
  it('is a radio group with one tab stop and arrow-key selection', () => {
    render(<Harness />);
    const group = screen.getByRole('radiogroup', { name: 'Range' });
    const radios = screen.getAllByRole('radio');
    expect(radios.map((r) => r.getAttribute('aria-checked'))).toEqual(['true', 'false', 'false']);
    expect(radios.map((r) => r.tabIndex)).toEqual([0, -1, -1]);
    fireEvent.keyDown(group, { key: 'ArrowRight' });
    expect(screen.getByRole('radio', { name: 'Month' })).toHaveAttribute('aria-checked', 'true');
    fireEvent.keyDown(group, { key: 'End' });
    expect(screen.getByRole('radio', { name: 'All' })).toHaveAttribute('aria-checked', 'true');
    fireEvent.keyDown(group, { key: 'ArrowRight' }); // wraps
    expect(screen.getByRole('radio', { name: 'Week' })).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(screen.getByRole('radio', { name: 'All' }));
    expect(screen.getByRole('radio', { name: 'All' })).toHaveAttribute('aria-checked', 'true');
  });
});

describe('Tabs', () => {
  function Harness() {
    const [value, setValue] = useState('one');
    return (
      <Tabs value={value} onValueChange={setValue}>
        <TabList label="Views">
          <Tab value="one">One</Tab>
          <Tab value="two">Two</Tab>
        </TabList>
        <TabPanel value="one">first</TabPanel>
        <TabPanel value="two">second</TabPanel>
      </Tabs>
    );
  }
  it('links tabs to panels and switches with click and arrow keys', () => {
    render(<Harness />);
    const [one, two] = screen.getAllByRole('tab');
    expect(one).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tabpanel')).toHaveTextContent('first');
    expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-labelledby', one!.id);
    one!.focus();
    fireEvent.keyDown(screen.getByRole('tablist'), { key: 'ArrowRight' });
    expect(two).toHaveAttribute('aria-selected', 'true');
    expect(document.activeElement).toBe(two);
    expect(screen.getByRole('tabpanel')).toHaveTextContent('second');
  });
});

describe('Switch and TextField', () => {
  it('Switch toggles and exposes its state and description', () => {
    const onChange = vi.fn();
    render(<Switch label="Captions" description="Shows the words." checked={false} onChange={onChange} />);
    const control = screen.getByRole('switch', { name: 'Captions' });
    expect(control).toHaveAttribute('aria-checked', 'false');
    expect(control).toHaveAccessibleDescription('Shows the words.');
    fireEvent.click(control);
    expect(onChange).toHaveBeenCalledWith(true);
  });

  it('TextField ties label, hint and error to the input', () => {
    const { rerender } = render(<TextField label="Email" hint="Used only to sign in." />);
    const input = screen.getByLabelText('Email');
    expect(input).toHaveAccessibleDescription('Used only to sign in.');
    expect(input).not.toHaveAttribute('aria-invalid');
    rerender(<TextField label="Email" hint="Used only to sign in." error="Enter a full address." />);
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAccessibleDescription('Enter a full address.');
  });
});

describe('Sheet and Dialog', () => {
  it('opens as a modal dialog named by its title and asks to close on Escape and on the close button', () => {
    const onClose = vi.fn();
    const { rerender } = render(
      <Sheet open={false} onClose={onClose} title="Which language?">
        body
      </Sheet>,
    );
    expect(screen.queryByText('body')).not.toBeInTheDocument();
    rerender(
      <Sheet open onClose={onClose} title="Which language?">
        body
      </Sheet>,
    );
    const dialog = screen.getByRole('dialog', { name: 'Which language?' });
    expect((dialog as HTMLDialogElement).open).toBe(true);
    expect(screen.getByText('body')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent(dialog, new Event('cancel', { cancelable: true }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('a non-dismissible dialog ignores Escape and has no close button', () => {
    const onClose = vi.fn();
    render(<Dialog open onClose={onClose} title="Finish first" dismissible={false} />);
    expect(screen.queryByRole('button', { name: 'Close' })).not.toBeInTheDocument();
    fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }));
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe('Chips, tags and toasts', () => {
  it('labels register and variety for assistive tech', () => {
    render(
      <>
        <RegisterTag register="colloquial" />
        <VarietyTag variety="egy" />
      </>,
    );
    expect(screen.getByText('colloquial').textContent).toBe('Register: colloquial');
    expect(screen.getByText('Egyptian').textContent).toBe('Variety: Egyptian');
  });

  it('toggle chips expose pressed state; removable chips have a named remove button', () => {
    const onClick = vi.fn();
    const onRemove = vi.fn();
    render(
      <>
        <Chip selected onClick={onClick}>
          food
        </Chip>
        <Chip onRemove={onRemove} removeLabel="Remove leche">
          leche
        </Chip>
      </>,
    );
    expect(screen.getByRole('button', { name: 'food' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Remove leche' }));
    expect(onRemove).toHaveBeenCalled();
  });

  it('toasts appear in a polite live region and leave on their own', () => {
    vi.useFakeTimers();
    function Trigger() {
      const { toast } = useToast();
      return <button onClick={() => toast({ title: 'Saved for later', duration: 1000 })}>go</button>;
    }
    render(
      <ToastProvider>
        <Trigger />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByText('go'));
    const status = screen.getByRole('status');
    expect(status).toHaveAttribute('aria-live', 'polite');
    expect(status).toHaveTextContent('Saved for later');
    act(() => {
      vi.advanceTimersByTime(1100);
    });
    expect(status).not.toHaveTextContent('Saved for later');
    vi.useRealTimers();
  });
});
