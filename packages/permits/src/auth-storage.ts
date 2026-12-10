/** Describe a credential storage backend without exposing paths or secrets. */
export const describeCredentialStorage = (storage: string): string => {
  switch (storage) {
    case 'file': {
      return '0600 file fallback (no OS keychain available)';
    }
    case 'keychain': {
      return 'OS keychain';
    }
    case 'memory': {
      return 'in-memory credentials mock';
    }
    default: {
      return `custom store (${storage})`;
    }
  }
};
