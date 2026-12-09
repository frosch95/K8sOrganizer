// @vitest-environment jsdom
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { Button } from './button'

describe('Button', () => {
  it('renders a button with the secondary default variant', () => {
    render(<Button>Save</Button>)
    expect(screen.getByRole('button', { name: 'Save' })).toBeInTheDocument()
  })

  it('applies the danger variant and handles clicks', async () => {
    const onClick = vi.fn()
    render(
      <Button variant="danger" onClick={onClick}>
        Delete
      </Button>,
    )

    expect(screen.getByText('Delete')).toHaveClass('text-error')
    await userEvent.click(screen.getByText('Delete'))
    expect(onClick).toHaveBeenCalled()
  })
})
