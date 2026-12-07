# SPDX-License-Identifier: Apache-2.0
include $(TOPDIR)/rules.mk
NUCI_APP_ID:=clamav
NUCI_APP_TITLE:=NuCI app: ClamAV antivirus
NUCI_APP_DEPENDS:=+clamav +freshclam
NUCI_APP_EXTRA_DEPENDS:=rpcd-mod-nuci (>=0.5.0-r4)
PKG_VERSION:=0.6.0
PKG_RELEASE:=1
include ../nuci-app.mk
# Generated controllers are outside the package file list: stop and remove them here.
define Package/$(PKG_NAME)/prerm
#!/bin/sh
if [ -z "$${IPKG_INSTROOT}" ]; then
 for name in clamav freshclam; do
  [ ! -x "/etc/init.d/nuci-$$name" ] || "/etc/init.d/nuci-$$name" stop
  [ ! -x "/etc/init.d/nuci-$$name" ] || "/etc/init.d/nuci-$$name" disable
  if [ -f "/etc/nuci-clamav/$$name.enabled" ]; then
   if [ "$$(cat "/etc/nuci-clamav/$$name.enabled")" = 1 ]; then "/etc/init.d/$$name" enable; else "/etc/init.d/$$name" disable; fi
   rm -f "/etc/nuci-clamav/$$name.enabled"
  fi
  rm -f "/etc/init.d/nuci-$$name"
 done
fi
exit 0
endef
$(eval $(call BuildPackage,$(PKG_NAME)))
