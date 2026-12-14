/**
 * Happy DOM keeps the document between tests in a file, so every render is
 * unmounted explicitly. Without this, a query can find a node from the
 * previous test and pass for the wrong reason.
 */
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

afterEach(() => {
  cleanup();
});
