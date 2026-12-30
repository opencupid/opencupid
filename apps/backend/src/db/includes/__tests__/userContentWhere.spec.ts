import { describe, it, expect } from 'vitest'
import { editableContentWhere, publicContentWhere, viewableContentWhere } from '../userContentWhere'

describe('userContentWhere', () => {
  it('publicContentWhere excludes deleted, hidden and moderated content', () => {
    expect(publicContentWhere).toEqual({ isDeleted: false, isVisible: true, isModerated: false })
  })

  it('viewableContentWhere adds the viewer’s own hidden and moderated content', () => {
    expect(viewableContentWhere('viewer-1')).toEqual({
      isDeleted: false,
      OR: [{ postedById: 'viewer-1' }, { isDeleted: false, isVisible: true, isModerated: false }],
    })
  })

  it('editableContentWhere is limited to the author’s own unmoderated content', () => {
    expect(editableContentWhere('p1')).toEqual({
      postedById: 'p1',
      isDeleted: false,
      isModerated: false,
    })
  })
})
