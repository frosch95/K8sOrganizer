// @vitest-environment jsdom
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import { useToastStore } from '../store/toast'
import { Toasts } from './Toasts'

beforeEach(() => {
  useToastStore.setState({ toasts: [] })
})

describe('Toasts', () => {
  it('renders nothing when there are no toasts', () => {
    render(<Toasts />)
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('renders a toast message and dismisses it on click', async () => {
    useToastStore.setState({ toasts: [{ id: 't1', message: 'Saved', variant: 'ok' }] })
    render(<Toasts />)

    expect(screen.getByText('Saved')).toBeInTheDocument()

    await userEvent.click(screen.getByLabelText('Dismiss'))
    expect(useToastStore.getState().toasts).toEqual([])
  })
})
