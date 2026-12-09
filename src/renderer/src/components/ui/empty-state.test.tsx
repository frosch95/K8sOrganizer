// @vitest-environment jsdom
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Info } from 'lucide-react'
import { describe, expect, it, vi } from 'vitest'
import { EmptyState } from './empty-state'

describe('EmptyState', () => {
  it('renders the title and description', () => {
    render(<EmptyState icon={Info} title="Nothing here" description="Try another filter" />)
    expect(screen.getByText('Nothing here')).toBeInTheDocument()
    expect(screen.getByText('Try another filter')).toBeInTheDocument()
  })

  it('renders and triggers an action', async () => {
    const onAction = vi.fn()
    render(<EmptyState icon={Info} title="Empty" actionLabel="Create" onAction={onAction} />)

    await userEvent.click(screen.getByText('Create'))
    expect(onAction).toHaveBeenCalled()
  })
})
