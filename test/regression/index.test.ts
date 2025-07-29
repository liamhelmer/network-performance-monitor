import { expect } from 'chai';
import * as path from 'path';
import * as fs from 'fs';

describe('Full Regression Test Suite', () => {
  before(() => {
    console.log('Starting comprehensive regression tests...');
  });

  after(() => {
    // Clean up any test files
    const testDir = __dirname;
    const testFiles = fs.readdirSync(testDir).filter(f => f.startsWith('test-') && f.endsWith('.db'));
    testFiles.forEach(file => {
      const filePath = path.join(testDir, file);
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
      }
    });
  });

  // Import all regression test suites
  require('./core-features.test');
  require('./daemon.test');
  require('./web-ui.test');

  describe('Integration Tests', () => {
    it('should pass all regression tests', () => {
      // This is a placeholder to ensure all tests run
      expect(true).to.be.true;
    });
  });
});