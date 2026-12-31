import { createApp } from './app';
import { googleKeys, lookupAccount } from './lib/firebase-token';

export default createApp({ keys: googleKeys, lookup: lookupAccount });
