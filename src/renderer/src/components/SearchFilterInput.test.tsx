// @vitest-environment jsdom
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { SearchFilterInput } from './SearchFilterInput'

vi.mock('../store/i18n', () => ({ useT: () => (key: string) => key }))

describe('SearchFilterInput', () => {
  it('reports typed input', async () => {
    const onChange = vi.fn()
    render(<SearchFilterInput value="" onChange={onChange} />)

    await userEvent.type(screen.getByRole('textbox'), 'web')
    expect(onChange).toHaveBeenCalled()
  })

  it('shows a clear button and resets the filter', async () => {
    const onChange = vi.fn()
    render(<SearchFilterInput value="web" onChange={onChange} />)

    await userEvent.click(screen.getByLabelText('table.clearNameFilter'))
    expect(onChange).toHaveBeenCalledWith('')
  })
})
