import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { SensitivitySelect, SensitivityBadge, IncludeInExportCheckbox } from '~/components/SensitivityControl';

vi.mock('~/lib/language-context', () => ({
  useLanguage: () => ({ t: (key: string) => key }),
}));

describe('SensitivitySelect', () => {
  it('does not show the excluded-from-export note for normal sensitivity', () => {
    render(<SensitivitySelect value="normal" onChange={vi.fn()} />);
    expect(screen.queryByText('sensitivity.excludedFromExport')).not.toBeInTheDocument();
  });

  it('shows the excluded-from-export note for high sensitivity', () => {
    render(<SensitivitySelect value="high" onChange={vi.fn()} />);
    expect(screen.getByText('sensitivity.excludedFromExport')).toBeInTheDocument();
  });

  it('calls onChange with the selected value', () => {
    const onChange = vi.fn();
    render(<SensitivitySelect value="normal" onChange={onChange} />);
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'high' } });
    expect(onChange).toHaveBeenCalledWith('high');
  });
});

describe('SensitivityBadge', () => {
  it('renders nothing for normal sensitivity', () => {
    const { container } = render(<SensitivityBadge sensitivity="normal" />);
    expect(container).toBeEmptyDOMElement();
  });

  it('renders nothing when sensitivity is undefined', () => {
    const { container } = render(<SensitivityBadge />);
    expect(container).toBeEmptyDOMElement();
  });

  it('renders the badge for high sensitivity', () => {
    render(<SensitivityBadge sensitivity="high" />);
    expect(screen.getByText('sensitivity.badgeHigh')).toBeInTheDocument();
  });
});

describe('IncludeInExportCheckbox', () => {
  it('is checked when sensitivity is normal', () => {
    render(<IncludeInExportCheckbox id="test" sensitivity="normal" onChange={vi.fn()} />);
    expect(screen.getByRole('checkbox')).toBeChecked();
  });

  it('is unchecked when sensitivity is high', () => {
    render(<IncludeInExportCheckbox id="test" sensitivity="high" onChange={vi.fn()} />);
    expect(screen.getByRole('checkbox')).not.toBeChecked();
  });

  it('reports high when unchecked', () => {
    const onChange = vi.fn();
    render(<IncludeInExportCheckbox id="test" sensitivity="normal" onChange={onChange} />);
    fireEvent.click(screen.getByRole('checkbox'));
    expect(onChange).toHaveBeenCalledWith('high');
  });

  it('reports normal when checked', () => {
    const onChange = vi.fn();
    render(<IncludeInExportCheckbox id="test" sensitivity="high" onChange={onChange} />);
    fireEvent.click(screen.getByRole('checkbox'));
    expect(onChange).toHaveBeenCalledWith('normal');
  });
});
