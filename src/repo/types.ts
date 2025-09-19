export interface RepoOperation {
  type: 'create' | 'update' | 'delete';
  collection: string;
  rkey: string;
  record?: any;
  cid?: string;
  timestamp: number;
}

export interface RepoCommit {
  seq: number;
  rev: string;
  rootCid: string;
  prevCid?: string;
  operations: RepoOperation[];
  timestamp: number;
}

export interface RepoState {
  did: string;
  head: string;
  commits: RepoCommit[];
  lastSeq: number;
}