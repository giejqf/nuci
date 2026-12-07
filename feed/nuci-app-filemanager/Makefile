# SPDX-License-Identifier: Apache-2.0
include $(TOPDIR)/rules.mk
NUCI_APP_ID:=filemanager
NUCI_APP_TITLE:=NuCI app: File manager
NUCI_APP_DEPENDS:=+nuci-app-filebrowser
NUCI_APP_EXTRA_DEPENDS:=nuci-app-filebrowser (>=0.6.0-r1)
PKG_VERSION:=0.6.0
PKG_RELEASE:=1
include ../nuci-app.mk

define Package/$(PKG_NAME)/prerm
#!/bin/sh
[ -n "$${IPKG_INSTROOT}" ] || /usr/libexec/nuci/filemanager-cleanup || exit 1
exit 0
endef

$(eval $(call BuildPackage,$(PKG_NAME)))
