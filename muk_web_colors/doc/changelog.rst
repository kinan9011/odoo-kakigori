`1.1.0`
-------

- Security: color values are validated server-side (hex only, ``#rgb`` or
  ``#rrggbb``); invalid values raise a ``ValidationError`` instead of being
  written into the SCSS asset
- Security: reading, changing and resetting color assets requires the
  system administrator group
- Empty color values reset the variable to the module default
- Only ``static/*.scss`` assets can be edited; asset lookup is an exact match
  and the bundle name must be a dotted identifier (no ``..`` segment)
- Existing customizations are not rewritten on upgrade; use *Reset* in the
  settings if a stored value is not a plain hex color

`1.0.0`
-------

- Initial Release
