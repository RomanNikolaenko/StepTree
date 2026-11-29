import { TestBed } from '@angular/core/testing';
import { StateStorage } from './storage';

describe('StateStorage', () => {
  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({});
  });

  it('delays writes so typing does not hit the disk on every key', () => {
    const storage = TestBed.inject(StateStorage);
    storage.save('user-1', '{"v":1}');
    expect(localStorage.getItem('step-tree.v1:user-1')).toBeNull();
  });

  it('writes pending changes right away when destroyed', () => {
    const storage = TestBed.inject(StateStorage);
    storage.save('user-1', '{"v":2}');

    TestBed.resetTestingModule();

    expect(localStorage.getItem('step-tree.v1:user-1')).toBe('{"v":2}');
  });
});
