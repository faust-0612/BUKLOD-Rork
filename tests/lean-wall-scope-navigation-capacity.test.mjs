import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {wallPhotoCapacity,checkWallPhotoCapacity,WALL_STORAGE_NOTICE} from '../src/lib/communityWallLean.ts';

test('unknown or exhausted capacity pauses only new photo uploads',()=>{
  for(const flag of [false,0,1,undefined,null,'true']){
    const allowed=wallPhotoCapacity({wall_photo_capacity_available:flag});
    assert.equal(allowed,false);
    for(const edit of [undefined,[],[{mediaPath:'existing/original.jpg'}]]) checkWallPhotoCapacity(allowed,edit);
    assert.throws(()=>checkWallPhotoCapacity(allowed,[{mediaPath:null}]),{message:WALL_STORAGE_NOTICE});
  }
  assert.equal(wallPhotoCapacity(null),false);
  assert.equal(wallPhotoCapacity(),false);
});
test('explicit headroom allows new photos while keeping the write policy separate',()=>{
  const allowed=wallPhotoCapacity({wall_photo_capacity_available:true});
  assert.equal(allowed,true);
  checkWallPhotoCapacity(allowed,[{mediaPath:null}]);
});
test('public and scoped drafts stop before upload and post editing checks only new assets',()=>{
  for(const file of ['src/app/(tabs)/buklod.tsx','src/components/BuklodExclusiveScopeCommunity.tsx','src/app/post/[id].tsx']){
    const source=readFileSync(file,'utf8');
    assert.match(source,/checkWallPhotoCapacity\(photoCapacity, nextPhotos\);\s*const saved\s*=\s*await saveCommunityPostEdit/);
    if(!file.includes('/post/'))assert.match(source,/photos.length && !photoCapacity[\s\S]*?checkWallDraft\(photos,/);
    if(file.includes('(tabs)'))assert.match(source,/recovered.assets.length && !photoCapacity\)throw Error\(WALL_STORAGE_NOTICE\)/);
  }
  const create=readFileSync('src/app/community/create.tsx','utf8');
  assert.match(create,/if\(photo&&!photoCapacity\)return Alert.alert/);
  assert.match(create,/if\(resource\).*sha256BuklodResource/);
});
