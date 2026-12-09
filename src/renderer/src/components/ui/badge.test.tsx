// @vitest-environment jsdom
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { Badge } from './badge'

describe('Badge', () => {
  it('renders children with the neutral variant by default', () => {
    render(<Badge>Ready</Badge>)
    expect(screen.getByText('Ready')).toHaveClass('bg-hover')
  })

  it('applies the requested variant class', () => {
    render(<Badge variant="error">Failed</Badge>)
    expect(screen.getByText('Failed')).toHaveClass('text-error')
  })
})
