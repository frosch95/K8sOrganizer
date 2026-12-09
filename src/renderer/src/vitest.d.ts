// Type augmentation for the jest-dom matchers (toBeInTheDocument, toHaveClass,
// ...) used by the renderer's jsdom tests. Importing the vitest entry registers
// the matchers on vitest's Assertion interface for the web typecheck.
import '@testing-library/jest-dom/vitest'
